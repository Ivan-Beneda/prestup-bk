"""Independent forward-round check against two local IDS BK GTFS archives.

Python 3.11+ with Europe/Bratislava timezone data. No network, cache or
export. The production implementation scans backwards in a browser worker.
This reference parses CSV through the standard library, pushes board-ready
labels forwards and compares arrival/departure/change Pareto frontiers.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import re
import subprocess
import unicodedata
from bisect import bisect_right
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zipfile import ZipFile
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("Europe/Bratislava")
DAY = timedelta(days=1)
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")


def clock(source):
    h, m, s = map(int, source.split(":"))
    return (h * 60 + m) * 60 + s


def normal(label):
    if label == "Bratislava, AS":
        label = "Bratislava, Autobusová stanica"
    simple = unicodedata.normalize("NFD", label.lower())
    return re.sub("[^a-z0-9]+", " ", "".join(c for c in simple if not unicodedata.combining(c))).strip()


def distance(a, b):
    dx = (a[2] - b[2]) * math.cos(math.radians((a[1] + b[1]) / 2))
    dy = a[1] - b[1]
    return int(6371000 * math.radians(math.hypot(dx, dy)) + 0.5)


def walking(a, b):
    # Compare like for like with the documented platform-change allowance.
    extra = 3 if (a[0] == "Bratislava, AS") != (b[0] == "Bratislava, AS") else 0
    return (math.ceil(distance(a, b) * 1.35 / 70) + extra) * 60


def records(z, name):
    with z.open(name + ".txt") as member:
        yield from csv.DictReader(io.TextIOWrapper(member, encoding="utf-8-sig", newline=""))


class Reference:
    def __init__(self):
        self.stops = []
        self.groups = defaultdict(list)
        self.services = defaultdict(list)
        self.exceptions = {}
        self.week = {}
        self.bridges = defaultdict(list)
        self.paths = []

    def add(self, path, agency):
        def key(value):
            return agency + "/" + value

        print(agency, hashlib.sha256(path.read_bytes()).hexdigest())
        calls = defaultdict(list)
        service_id, stop_id, linked = {}, {}, {}
        with ZipFile(path) as z:
            for r in records(z, "stops"):
                name = r["stop_name"].strip()
                if agency == "city" and not name.startswith("Bratislava, "):
                    name = "Bratislava, " + name
                p = (name, float(r["stop_lat"]), float(r["stop_lon"]))
                n = len(self.stops)
                group = self.groups[normal(name)]
                assert all(distance(p, self.stops[q]) <= 500 for q in group), name
                group.append(n)
                self.stops.append(p)
                stop_id[r["stop_id"]] = n
            for r in records(z, "calendar"):
                self.week[key(r["service_id"])] = (
                    date.fromisoformat(r["start_date"]), date.fromisoformat(r["end_date"]),
                    [r[x] == "1" for x in DAYS],
                )
            for r in records(z, "calendar_dates"):
                self.exceptions[key(r["service_id"]), date.fromisoformat(r["date"])] = r["exception_type"] == "1"
            for r in records(z, "transfers"):
                a, b = key(r["from_trip_id"]), key(r["to_trip_id"])
                x, y = stop_id[r["from_stop_id"]], stop_id[r["to_stop_id"]]
                if r["transfer_type"] == "4":
                    linked[a] = b
                elif r["transfer_type"] == "0":
                    if normal(self.stops[x][0]) != normal(self.stops[y][0]) and distance(self.stops[x], self.stops[y]) <= 350:
                        self.bridges[a, x].append((b, y, walking(self.stops[x], self.stops[y])))
                else:
                    raise ValueError("This reference only supports transfer types 0 and 4")
            for r in records(z, "trips"):
                service_id[r["trip_id"]] = key(r["service_id"])
            for r in records(z, "stop_times"):
                k = r["trip_id"]
                calls[k].append((
                    stop_id[r["stop_id"]], clock(r["arrival_time"]), clock(r["departure_time"]),
                    r["pickup_type"] in ("", "0", "3"), r["drop_off_type"] in ("", "0", "3"),
                ))
        runs = {key(k): v for k, v in calls.items()}
        tail = set(linked.values())
        for trip, service in service_id.items():
            current = key(trip)
            if current in tail:
                continue
            chain = []
            while current:
                chain.append((current, runs[current]))
                current = linked.get(current)
            self.services[service].append(chain)
        self.paths = [
            [(j, walking(p, self.stops[j])) for j in self.groups[normal(p[0])]]
            for p in self.stops
        ]

    def operates(self, service, day):
        if (service, day) in self.exceptions:
            return self.exceptions[service, day]
        if service not in self.week:
            return False
        start, end, week = self.week[service]
        return start <= day <= end and week[day.weekday()]

    def frontier(self, query):
        x, y, stamp, hhmm, changes, minutes = query
        origin = set(self.groups[normal(x)])
        destination = set(self.groups[normal(y)])
        assert origin and destination, "Check input feed or selected stop names"
        day = date.fromisoformat(stamp)
        start = int(datetime.combine(day, time.fromisoformat(hhmm), ZONE).timestamp())
        latest = start + 21600
        limit = latest + 14400
        departures = []
        for delta in [-2, -1, 0, 1, 2]:
            service_day = day + delta * DAY
            offset = int(datetime.combine(service_day, time(12), ZONE).timestamp()) - 43200
            if offset > limit or offset + 2 * 86400 < start:
                continue
            for service, runs in self.services.items():
                if not self.operates(service, service_day):
                    continue
                for run in runs:
                    if offset + run[0][1][0][2] <= limit and offset + run[-1][1][-1][1] >= start:
                        departures.append((offset, run))

        results, previous = set(), {}
        for round_number in range(changes + 1):
            onward = defaultdict(list)
            for offset, chain in departures:
                left_origin = -1
                for code, trip in chain:
                    for i, (stop, arrival, departure, board, alight) in enumerate(trip):
                        arr, dep = offset + arrival, offset + departure
                        if arr > limit:
                            break
                        if left_origin != -1 and alight and i > 0 and arr - left_origin <= 14400:
                            if stop in destination:
                                results.add((left_origin, arr, round_number))
                            elif round_number < changes:
                                ready = arr + minutes * 60
                                for dest, walking_time in self.paths[stop]:
                                    onward[dest].append((ready + walking_time, left_origin))
                                for nxt, dest, walking_time in self.bridges.get((code, stop), ()):
                                    onward[dest, offset, nxt].append((ready + walking_time, left_origin))
                        if not board or i == len(trip) - 1 or dep < start:
                            continue
                        if round_number == 0:
                            if stop in origin and dep < latest:
                                left_origin = dep
                        else:
                            for key in (stop, (stop, offset, code)):
                                options = previous.get(key)
                                if not options:
                                    continue
                                n = bisect_right(options, (dep, math.inf))
                                if n:
                                    left_origin = max(left_origin, options[n-1][1])
            previous = {}
            for key, times in onward.items():
                labels = []
                for ready, initial in sorted(times):
                    if not labels or initial > labels[-1][1]:
                        labels.append((ready, initial))
                previous[key] = labels

        front = []
        for x in sorted(results, key=lambda a: (a[1], a[2], -a[0])):
            if not any(a >= x[0] and b <= x[1] and c <= x[2] for a, b, c in front):
                front.append(x)
        return front


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("regional", type=Path)
    parser.add_argument("city", type=Path)
    parser.add_argument("--monday", default="2026-12-14", type=date.fromisoformat)
    args = parser.parse_args()
    base = args.monday
    assert base.weekday() == 0
    mon = base.isoformat()
    sat = (base - 2*DAY).isoformat()
    night = (base + DAY).isoformat()
    eve = (base + 10*DAY).isoformat()
    holiday = (base + 11*DAY).isoformat()
    nxt = (base + 18*DAY).isoformat()
    weekday = (base + 25*DAY).isoformat()
    a = "Bratislava, Autobusová stanica"
    h = "Bratislava, Hlavná stanica"
    p = "Bratislava, Patrónka"
    m = "Bratislava, Most SNP"
    l = "Bratislava, Letisko / Airport"
    u = "Stupava, Centrum"
    s = "Senec, Aut. stanica"
    z = "Pezinok, Radničné námestie"
    cases = [
        [u, m, sat, "07:00", 2, 3], [u, m, mon, "07:00", 2, 3],
        [u, m, mon, "07:00", 1, 8], [u, m, mon, "07:00", 0, 3],
        [z, h, mon, "07:00", 2, 3], [z, h, mon, "07:00", 2, 12],
        ["Malacky, Žel. stanica", p, mon, "07:00", 0, 3],
        ["Vysoká pri Morave, Centrum", "Malacky, Žel. stanica", mon, "06:20", 0, 15],
        ["Gajary, Garáže", a, mon, "06:35", 0, 15],
        [h, l, mon, "11:24", 1, 5], [h, p, mon, "07:00", 2, 3],
        [s, l, mon, "07:00", 2, 3], [a, s, mon, "17:14", 1, 3],
        ["Bratislava, Hodžovo nám.", "Nová Dedinka, Športová", night, "00:12", 0, 3],
        [a, "Lozorno, Obecný úrad", mon, "23:12", 1, 3],
        [h, p, night, "00:06", 1, 5], [h, l, eve, "11:00", 1, 8],
        [s, l, eve, "07:00", 2, 5], [u, m, holiday, "09:00", 2, 3],
        ["Šamorín, Aut. stanica", a, nxt, "08:10", 0, 3],
        [z, h, weekday, "06:50", 2, 3], [l, u, mon, "16:30", 2, 5],
    ]
    reference = Reference()
    reference.add(args.regional, "region")
    reference.add(args.city, "city")
    checked = subprocess.run(
        ["node", str(Path(__file__).with_name("compare.mjs")), str(args.regional), str(args.city)],
        input=json.dumps(cases), check=True, capture_output=True, encoding="utf-8",
    )
    result = json.loads(checked.stdout)
    assert len(result["answers"]) == len(cases)
    assert result["groups"] == len(reference.groups)
    print("Station groups", result["groups"])
    total, errors = 0, []
    for i, (q, actual) in enumerate(zip(cases, result["answers"])):
        front = reference.frontier(q)
        total += len(front)
        expected = [list(a) for a in front[:60]]
        if actual["count"] != len(front) or actual["journeys"] != expected:
            errors.append((i+1, len(front), actual["count"], expected[:2], actual["journeys"][:2]))
        print(i+1, "options", len(front), "through" if actual["through"] else "")
    if errors:
        raise AssertionError(errors)
    if not total:
        raise ValueError("No matching services. Select a covered --monday.")
    print("Matched", len(cases), "queries and", total, "non-dominated options, comparing up to 60 per query.")


if __name__ == "__main__":
    main()
