import { createContext, useContext } from 'react';

export const initial = { stock: 0, operations: 0, any: 0 };
export const Revisions = createContext(initial);
export const useRevision = (key) => useContext(Revisions)[key];
