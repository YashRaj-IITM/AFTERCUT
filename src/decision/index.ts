/**
 * AFTERCUT decision science layer. Pure computation on top of src/core; no React, DOM or I/O.
 * Every number is produced by the core engine (evaluateCandidate, verifyPlan, remainingOffcuts,
 * placePartInRegion); this layer only aggregates it exactly.
 */
export * from './rational';
export * from './matrix';
export * from './ledger';
export * from './region';
export * from './capability';
export * from './atlas';
export * from './robust';
export * from './pareto';
