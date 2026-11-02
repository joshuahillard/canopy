import { createContext, useContext, type ReactNode } from 'react';

/** The widget's range picker, rendered by the tile or panel inside its own header row. */
export const RangeSlot = createContext<ReactNode>(null);
export const useRangeSlot = () => useContext(RangeSlot);
