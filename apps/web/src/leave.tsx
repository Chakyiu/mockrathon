import { createContext, useContext, type ReactNode } from "react";

const LeaveContext = createContext<(then: () => void) => void>((then) => then());

export function LeaveProvider({
  leave,
  children,
}: {
  leave: (then: () => void) => void;
  children: ReactNode;
}) {
  return <LeaveContext.Provider value={leave}>{children}</LeaveContext.Provider>;
}

export function useLeave(): (then: () => void) => void {
  return useContext(LeaveContext);
}
