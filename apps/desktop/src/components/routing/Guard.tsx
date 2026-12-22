import { getRec } from "@voquill/utilities";
import { useMemo } from "react";
import { useIsOnboarded } from "../../hooks/user.hooks";
import { useAppStore } from "../../store";
import { isEnterpriseFlavor } from "../../utils/env.utils";
import { getIsPureMode } from "../../utils/pure-mode.utils";
import { getIsLoggedIn } from "../../utils/user.utils";
import { Redirect } from "./Redirectors";

export type Node =
  | "dashboard"
  | "notFound"
  | "onboarding"
  | "routing"
  | "welcome";

type GuardState = {
  isOnboarded: boolean;
  isLoggedIn: boolean;
  isEnterpriseFlavor: boolean;
  isPureMode: boolean;
};

type GuardEdge = {
  to: Node;
  condition: (state: GuardState) => boolean;
};

type NodeDefinition = {
  edges: GuardEdge[];
  builder: (state: GuardState) => React.ReactNode;
};

type Graph = Record<Node, NodeDefinition>;

const graph: Graph = {
  welcome: {
    edges: [
      {
        to: "routing",
        condition: (s) =>
          s.isEnterpriseFlavor && s.isLoggedIn && !s.isPureMode,
      },
      {
        to: "dashboard",
        condition: (s) => s.isPureMode || s.isOnboarded,
      },
      {
        to: "onboarding",
        condition: (s) => !s.isPureMode && s.isLoggedIn && !s.isOnboarded,
      },
    ],
    builder: () => <Redirect to="/welcome" />,
  },
  onboarding: {
    edges: [
      {
        to: "routing",
        condition: (s) =>
          s.isEnterpriseFlavor && s.isLoggedIn && !s.isPureMode,
      },
      {
        to: "dashboard",
        condition: (s) => s.isPureMode || s.isOnboarded,
      },
    ],
    builder: () => <Redirect to="/onboarding" />,
  },
  dashboard: {
    edges: [
      {
        to: "routing",
        condition: (s) =>
          s.isEnterpriseFlavor && s.isLoggedIn && !s.isPureMode,
      },
      {
        to: "welcome",
        condition: (s) => !s.isPureMode && !s.isOnboarded,
      },
    ],
    builder: () => <Redirect to="/dashboard" />,
  },
  routing: {
    edges: [
      {
        to: "dashboard",
        condition: (s) => s.isPureMode,
      },
      {
        to: "welcome",
        condition: (s) => !s.isLoggedIn || !s.isEnterpriseFlavor,
      },
    ],
    builder: () => <Redirect to="/routing" />,
  },
  notFound: {
    edges: [],
    builder: () => <Redirect to="/not-found" />,
  },
};

export type GuardProps = {
  children: React.ReactNode;
  node: Node;
};

export const Guard = ({ children, node }: GuardProps) => {
  const isOnboarded = useIsOnboarded();
  const isLoggedIn = useAppStore(getIsLoggedIn);
  const isPureMode = useAppStore(getIsPureMode);

  const state = useMemo<GuardState>(
    () => ({
      isOnboarded,
      isLoggedIn,
      isEnterpriseFlavor: isEnterpriseFlavor(),
      isPureMode,
    }),
    [isOnboarded, isLoggedIn, isPureMode],
  );

  const redirectTo = useMemo(() => {
    const edges = getRec(graph, node)?.edges ?? [];
    for (const edge of edges) {
      if (edge.condition(state)) {
        return edge.to;
      }
    }

    return null;
  }, [node, state]);

  if (redirectTo) {
    const builder = getRec(graph, redirectTo)?.builder;
    if (builder) {
      return builder(state);
    }
  }

  return children;
};
