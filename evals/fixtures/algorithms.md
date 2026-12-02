# Data Structures, Week 6: Hash tables

## 1. The idea

A hash table stores key-value pairs in an array. A hash function turns a key into a number, and that number modulo the array size m gives the slot:

    index = h(key) mod m

With a good hash function, search, insert and delete all take O(1) time on average. The worst case is O(n), when every key lands in the same place.

A good hash function is:

- deterministic (the same key always gives the same hash),
- uniform (keys spread evenly over the slots),
- fast to compute,
- sensitive to the whole key, not just part of it.

**Load factor.** alpha = n / m, where n is the number of stored entries and m is the number of slots. Nearly every cost formula for a hash table is written in terms of alpha.

## 2. Collisions

Two different keys can hash to the same slot. This is a collision, and it cannot be avoided: there are more possible keys than slots (pigeonhole principle). Collisions also arrive earlier than intuition says. By the birthday paradox, 23 keys hashed into 365 slots already have a better than 50% chance of at least one collision.

There are two families of solutions.

### Separate chaining

Each slot holds a linked list (a "bucket") of all the entries that hash there.

- Expected cost of a search: Theta(1 + alpha).
- alpha may be greater than 1.
- Deletion is easy: remove the node from the list.

Java's HashMap uses chaining. Its defaults are an initial capacity of 16 and a load factor threshold of 0.75. When the threshold is passed, the capacity doubles. Since Java 8, a bucket that grows to 8 entries is converted from a list to a red-black tree (if the table has at least 64 slots), which improves the worst case for that bucket from O(n) to O(log n).

### Open addressing

Every entry lives in the array itself, so alpha can never exceed 1. On a collision, the table probes other slots in a fixed sequence until it finds a free one.

- **Linear probing:** try `(h(k) + i) mod m` for i = 0, 1, 2, ... It is cache-friendly, but it suffers from **primary clustering**: occupied slots merge into long runs, and a long run is more likely to be hit and grow even longer.
- **Quadratic probing:** try `(h(k) + c1*i + c2*i^2) mod m`. It avoids primary clustering but has secondary clustering: keys with the same first slot follow the same probe sequence.
- **Double hashing:** try `(h1(k) + i*h2(k)) mod m`. The second hash must never be 0 and should be coprime with m. It comes closest to ideal uniform probing.

**Cost of linear probing** (Knuth, 1963), as the expected number of probes:

- successful search: about `1/2 * (1 + 1/(1 - alpha))`
- unsuccessful search or insert: about `1/2 * (1 + 1/(1 - alpha)^2)`

| alpha | successful | unsuccessful |
| ----- | ---------- | ------------ |
| 0.5   | 1.5        | 2.5          |
| 0.75  | 2.5        | 8.5          |
| 0.9   | 5.5        | 50.5         |

The lesson from the table: linear probing is excellent up to about half full and falls apart as the table fills.

**Deleting under open addressing.** You cannot simply empty the slot. A search stops at the first empty slot it meets, so emptying a slot in the middle of a probe sequence would hide every key that was placed after it. The fix is a **tombstone**: a marker that says "deleted". Searches walk past tombstones and inserts may reuse them. Tombstones still take up room in probe sequences, so a table with many of them is slow until it is rehashed.

## 3. Resizing

When alpha passes a threshold, the table allocates a larger array (usually double) and re-inserts every entry, because each index depends on m. That one insert costs O(n).

Insertion is still **amortized O(1)**. With doubling, the copies made over n insertions add up to at most n + n/2 + n/4 + ..., which is less than 2n. Add the n insertions themselves and the total work is less than 3n, so the average per insertion is a constant. Growing by a fixed amount instead (say, 100 more slots each time) would make the total quadratic.

## 4. Hash tables in real languages

**Python dict.** Uses open addressing. It resizes when the table is two-thirds full. Since Python 3.7 a dict is guaranteed to keep insertion order. Keys must be hashable, which in practice means immutable: a tuple can be a key, a list cannot.

**The hash and equality contract.** If two objects are equal, they must have the same hash. The reverse is not required: unequal objects may share a hash, and that is just a collision. Breaking the contract makes entries impossible to find.

**Hash flooding.** If an attacker knows the hash function, they can send many keys that all collide. Inserting n such keys costs O(n^2) in total, which is enough to take a server down. The defence is a keyed, randomized hash function. Python has randomized string hashing by default since 3.3 and has used SipHash since 3.4.

## 5. Choosing between the two

|                        | Separate chaining        | Open addressing                 |
| ---------------------- | ------------------------ | ------------------------------- |
| alpha above 1          | allowed                  | impossible                      |
| Memory                 | extra pointers per entry | compact                         |
| Cache behaviour        | poor (follows pointers)  | good, especially linear probing |
| Deletion               | simple                   | needs tombstones                |
| Sensitive to high load | mildly                   | strongly                        |

## 6. For the midterm

Chaining and linear probing will be examined, including the two probe formulas. Quadratic probing will not be examined. Be ready to explain why deletion needs tombstones and why doubling gives amortized O(1).
