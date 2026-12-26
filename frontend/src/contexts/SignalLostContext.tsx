import { createContext } from 'react';

/** True while the server cannot be reached, so what is on screen may be out of date. */
export const SignalLostContext = createContext(false);
