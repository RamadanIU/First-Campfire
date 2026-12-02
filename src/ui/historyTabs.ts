/**
 * The tabs of the window of history and the lenses of the tree (step 2.10): plain lists without
 * imports — the launch parameters (src/app/params.ts) read them before the game and its data load.
 */
export const HISTORY_TABS = ['chronicle', 'tree', 'population'] as const;
export type HistoryTab = (typeof HISTORY_TABS)[number];
export const TREE_LENSES = ['none', 'hair', 'eyes', 'kin'] as const;
export type TreeLens = (typeof TREE_LENSES)[number];
