/**
 * Public surface of the engine's WRITE modules (Round 2). Imported ONLY through the lazy gate
 * (src/ui/lazyWrite.ts) when Convert mode is on, never by the read path (F4).
 */
export * from './guard';
export * from './provider';
