# Rubik's Cube Solver

A two-phase (Kociemba) Rubik's Cube solver in a single TypeScript file, built for the make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026".

It reads each scrambled cube as a 54-character facelet string from `MAKEFUN_INPUT_DIR/<id>/cube.txt` (faces in U, R, F, D, L, B order) and writes the solution in half-turn metric to `MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

How it works:

- Cubie model with coordinate move tables (corner twist, edge flip, slice position for phase 1; corner permutation, U/D edge permutation and slice permutation for phase 2) and BFS pruning tables, all generated at startup.
- A quick first solution per cube, then anytime tightening: phase-1 endpoints are enumerated by increasing depth and finished with an IDA* phase-2 search, keeping every shorter solution found.
- The same search runs on the cube, its inverse, and on two whole-cube rotations (three phase-1 axes in total), which finds shorter two-phase splits.
- All budgets are deterministic node counts, never wall-clock time, so repeated runs produce byte-identical output. A valid solution for every cube is written out before the improvement pass starts.
