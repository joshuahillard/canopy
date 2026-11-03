import { createContext, useContext, type ReactNode } from 'react';
import { RANGE_LABEL, type UsageRange } from './usageMath';

/** The widget's range picker, rendered by the tile or panel inside its own header row. */
export const RangeSlot = createContext<ReactNode>(null);
export const useRangeSlot = () => useContext(RangeSlot);

/** Name of the data set a widget is pointed at, or null when it follows the dashboard range. */
export const SourceLabel = createContext<string | null>(null);
/** Lower-case label for a widget title: the data set name, else the range ("7 days"). */
export const useRangeLabel = (range: UsageRange) => useContext(SourceLabel) ?? RANGE_LABEL[range].toLowerCase();
