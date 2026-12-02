# Week 6 - Sorting and trees

## Sorting

| Algorithm  | Average    | Worst      | Extra space | Stable |
| ---------- | ---------- | ---------- | ----------- | ------ |
| Quicksort  | O(n log n) | O(n^2)     | O(log n)    | no     |
| Merge sort | O(n log n) | O(n log n) | O(n)        | yes    |
| Heapsort   | O(n log n) | O(n log n) | O(1)        | no     |

Quicksort hits its worst case when the pivot is always the smallest or
largest element, for example sorted input with a first-element pivot. A random
pivot makes that very unlikely.

Merge sort is stable because the merge step takes from the left run first on
ties, so equal elements keep their original order.

## Linear structures

- Stack: last in, first out. Queue: first in, first out.
- Dynamic array: append is O(1) amortized. Inserting at the front is O(n).
- Linked list: inserting at the front is O(1). No random access.

## Hash tables

Average O(1) lookup, insert and delete. Worst case O(n) when many keys
collide. Keep the load factor low and use a good hash function.

## Trees and heaps

Binary search tree: for every node, keys in the left subtree are smaller and
keys in the right subtree are larger. A balanced BST (AVL, red-black) keeps
the height at O(log n), so search, insert and delete are O(log n).

Binary heap: insert and extract-min are O(log n), peek is O(1). Building a
heap from an array with bottom-up heapify is O(n).

Binary search needs a sorted array and runs in O(log n).

## Graphs

- BFS uses a queue and explores level by level. DFS uses a stack or recursion.
- Dijkstra: single-source shortest paths with non-negative edge weights.
- Topological sort: only for directed acyclic graphs.
