import { useSyncExternalStore } from 'react';
import { machinesState, subscribe, type MachinesState } from './machines';

export function useMachines(): MachinesState {
  return useSyncExternalStore(subscribe, machinesState);
}
