"""Linjenetværk: graf af vandløbssegmenter, hovedløb, Dijkstra og Douglas–Peucker.

Alle funktioner er deterministiske: knuder identificeres ved koordinater afrundet til 0,1 m, og
uafgjorte valg afgøres af knudens nøgle.
"""

from __future__ import annotations

import heapq
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import TypeVar

import numpy as np

Key = tuple[int, int]  # koordinat i decimeter
N = TypeVar("N", int, tuple[int, int])  # vejknuder (OSM-id) eller vandløbsknuder (Key)


def key_of(e: float, n: float) -> Key:
    return (int(round(e * 10.0)), int(round(n * 10.0)))


@dataclass
class Graph:
    xy: dict[Key, tuple[float, float]] = field(default_factory=dict)
    adj: dict[Key, dict[Key, float]] = field(default_factory=dict)
    flow: set[tuple[Key, Key]] = field(default_factory=set)  # (a, b): digitaliseret fra a mod b
    bridges: list[tuple[Key, Key, float]] = field(default_factory=list)

    def add_node(self, k: Key, e: float, n: float) -> None:
        if k not in self.xy:
            self.xy[k] = (e, n)
            self.adj[k] = {}

    def add_edge(self, a: Key, b: Key, weight: float) -> None:
        if a == b:
            return
        if b not in self.adj[a] or weight < self.adj[a][b]:
            self.adj[a][b] = weight
            self.adj[b][a] = weight

    def length(self, nodes: Iterable[Key] | None = None) -> float:
        keep = set(self.adj) if nodes is None else set(nodes)
        return sum(w for a in keep for b, w in self.adj[a].items() if b in keep and a < b)


def graph_from_lines(lines: Iterable[np.ndarray]) -> Graph:
    g = Graph()
    for line in lines:
        prev: Key | None = None
        for e, n in np.asarray(line, dtype=np.float64):
            k = key_of(e, n)
            g.add_node(k, float(e), float(n))
            if prev is not None and prev != k:
                pe, pn = g.xy[prev]
                g.add_edge(prev, k, float(np.hypot(e - pe, n - pn)))
                g.flow.add((prev, k))
            prev = k
    return g


def components(g: Graph) -> list[list[Key]]:
    seen: set[Key] = set()
    out: list[list[Key]] = []
    for start in sorted(g.adj):
        if start in seen:
            continue
        stack, comp = [start], []
        seen.add(start)
        while stack:
            k = stack.pop()
            comp.append(k)
            for nb in g.adj[k]:
                if nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        out.append(sorted(comp))
    return out


def bridge_gaps(g: Graph, max_gap: float) -> None:
    """Forbind adskilte stykker, hvor et endepunkt ligger højst ``max_gap`` m fra et andet stykke.

    OSM og GeoDanmark har små huller ved broer, rør og digitaliseringsfejl. Kun endepunkter (grad 1)
    kan forbindes, og altid til det nærmeste punkt i et andet stykke; det korteste hul lukkes først.
    """
    while True:
        comps = components(g)
        if len(comps) <= 1:
            return
        keys = [k for comp in comps for k in comp]
        comp_id = np.array([i for i, comp in enumerate(comps) for _ in comp])
        xy = np.array([g.xy[k] for k in keys])
        best: tuple[float, Key, Key] | None = None
        for i, k in enumerate(keys):
            if len(g.adj[k]) > 1:
                continue
            d = np.hypot(xy[:, 0] - xy[i, 0], xy[:, 1] - xy[i, 1])
            d[comp_id == comp_id[i]] = np.inf
            j = int(np.argmin(d))
            if d[j] <= max_gap:
                cand = (float(d[j]), min(k, keys[j]), max(k, keys[j]))
                if best is None or cand < best:
                    best = cand
        if best is None:
            return
        dist, a, b = best
        g.add_edge(a, b, dist)
        g.bridges.append((a, b, dist))


def dijkstra(
    adj: dict[N, dict[N, float]], source: N
) -> tuple[dict[N, float], dict[N, N]]:
    dist: dict[N, float] = {source: 0.0}
    prev: dict[N, N] = {}
    heap: list[tuple[float, N]] = [(0.0, source)]
    done: set[N] = set()
    while heap:
        d, k = heapq.heappop(heap)
        if k in done:
            continue
        done.add(k)
        for nb in sorted(adj[k]):
            nd = d + adj[k][nb]
            if nd < dist.get(nb, float("inf")):
                dist[nb] = nd
                prev[nb] = k
                heapq.heappush(heap, (nd, nb))
    return dist, prev


def path_to(prev: dict[N, N], source: N, target: N) -> list[N]:
    path = [target]
    while path[-1] != source:
        if path[-1] not in prev:
            raise ValueError("Ingen forbindelse mellem start og mål")
        path.append(prev[path[-1]])
    path.reverse()
    return path


def _segment_distances(points: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    denom = float(ab @ ab)
    if denom == 0.0:
        return np.hypot(points[:, 0] - a[0], points[:, 1] - a[1])
    t = np.clip(((points - a) @ ab) / denom, 0.0, 1.0)
    proj = a + t[:, None] * ab
    return np.hypot(points[:, 0] - proj[:, 0], points[:, 1] - proj[:, 1])


def _dp_scalar(xy: np.ndarray, tolerance: float) -> np.ndarray:
    count = len(xy)
    if count <= 2:
        return np.arange(count)
    keep = np.zeros(count, dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, count - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        d = _segment_distances(xy[i + 1 : j], xy[i], xy[j])
        k = int(np.argmax(d))
        if d[k] > tolerance:
            m = i + 1 + k
            keep[m] = True
            stack.append((m, j))
            stack.append((i, m))
    return np.flatnonzero(keep)


def douglas_peucker(xy: np.ndarray, tolerance: np.ndarray) -> np.ndarray:
    """Indeks for de punkter, Douglas–Peucker beholder.

    ``tolerance`` er pr. punkt. Linjen deles i løb med samme tolerance (fx inden for og uden for den
    lokale afgrænsning), og hvert løb forenkles for sig; løbene deler grænsepunktet. Dermed gælder
    2 m inden for afgrænsningen og 15 m uden for, uden at den fine tolerance smitter af på resten.
    Kun oprindelige punkter bevares, så kumulative km kan aflæses på den fulde linje.
    """
    count = len(xy)
    if count <= 2:
        return np.arange(count)
    tol = np.asarray(tolerance, dtype=np.float64)
    starts = np.flatnonzero(tol[1:] != tol[:-1]) + 1
    bounds = [0, *starts.tolist(), count - 1]
    keep: set[int] = {0, count - 1}
    for a, b in zip(bounds, bounds[1:]):
        if b > a:
            keep.update((a + _dp_scalar(xy[a : b + 1], float(tol[a]))).tolist())
    return np.array(sorted(keep), dtype=np.int64)
