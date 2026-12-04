---
inclusion: always
---
# Geometry conventions

- Units: integer millimetres. Money: integer minor units. Probability: integer basis points.
- Origin top-left. x grows right, y grows down. Rect is `{x, y, w, h}`.
- A vertical cut splits width: `first` is left with width `at`. A horizontal cut splits height: `first` is top with height `at`.
- Each cut leaves `first`, a kerf strip of `kerf` mm, then `second` (`dim - at - kerf`). Both regions must be at least 1 mm.
- A part needs no cut along an axis where it equals the region dimension.
- A leftover smaller than kerf + 1 mm beside a part is not representable; such placement is rejected (conservative).
- Area identity per layout: parts + kerf + offcuts = sheet area, exactly.
