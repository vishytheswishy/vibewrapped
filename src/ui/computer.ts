import { useSyncExternalStore } from "react";
import { type Computer, computerOf } from "./agent.ts";

const never = () => () => {};
const here = () => computerOf(navigator.userAgent, navigator.maxTouchPoints);

/** `guess` is what the server read from the request, so the first paint is already right. */
export const useComputer = (guess: Computer): Computer =>
  useSyncExternalStore(never, here, () => guess);
