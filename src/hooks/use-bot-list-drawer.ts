import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

export interface DrawerPlace {
  selectedId: string;
  botThread: string | undefined;
  groupThread: string | undefined;
  view: string;
  mcpServersOpen?: boolean;
  settingsOpen: boolean;
}

interface DrawerState {
  open: boolean;
  fromList: boolean;
  first: boolean;
}

const CLOSED: DrawerState = { open: false, fromList: false, first: false };

export function useBotListDrawer(place: DrawerPlace) {
  const [state, setState] = useState<DrawerState>(CLOSED);
  const acted = useRef(false);
  const show = useCallback(() => { acted.current = false; setState((s) => ({ ...s, open: true, first: false })); }, []);
  const hide = useCallback(() => setState((s) => ({ ...s, open: false, first: false })), []);
  const noteAction = useCallback((_event: SyntheticEvent) => {
    acted.current = true;
  }, []);
  const leave = useCallback(() => setState((s) => (s.open ? { open: false, fromList: true, first: false } : s)), []);
  useEffect(() => {
    leave();
  }, [place.selectedId, place.view, leave]);
  useEffect(() => {
    if (place.mcpServersOpen) leave();
  }, [place.mcpServersOpen, leave]);
  useEffect(() => {
    if (place.settingsOpen) leave();
  }, [place.settingsOpen, leave]);
  useEffect(() => {
    if (acted.current) leave();
  }, [place.botThread, place.groupThread, leave]);
  const back = useCallback(() => {
    acted.current = false;
    setState((s) => (s.open ? { ...s, open: false, first: false } : s.fromList ? { open: true, fromList: false, first: true } : s));
  }, []);
  const backSteps = (state.open && !state.first ? 1 : 0) + (state.fromList ? 1 : 0);
  return { open: state.open, show, hide, noteAction, back, backSteps };
}
