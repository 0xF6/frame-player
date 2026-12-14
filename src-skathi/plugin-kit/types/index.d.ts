// What `@frameplayer/plugin` gives. The tags are in `elements.d.ts`.
/// <reference path="./elements.d.ts" />
import type { Component } from 'svelte';

/** What a section, the settings or the search is drawn with. */
export interface ViewProps {
  kind: 'section' | 'settings' | 'search';
  /** The section's id in the manifest. */
  section?: string;
  /** Where in the section the player asks to begin. */
  route?: string;
  /** What the viewer searches for, in the player's own search. */
  query?: string;
}

/** A track: its place from 1, or words its language or title is found by; `false` for none. */
export type Track = number | { lang?: string; title?: string };

export interface Film {
  /** Your name for the film, up to 200 characters. With `source` it is what the history remembers, and what `open` is given later. */
  key: string;
  /** Tells apart what one plugin serves from several places. */
  source?: string;
  /** What it belongs to, a season: the tracks chosen in one of them are chosen in the rest. */
  group?: string;
  /** Where it plays from now. Never kept: `open` is asked for a fresh one. On a host the plugin may reach. */
  url: string;
  title: string;
  headers?: Record<string, string>;
  /** Seconds. Over everything the player remembers. */
  startAt?: number;
  /**
   * Where your service says the viewer stopped, in seconds. The newer of this and the player's own record is
   * taken; without `updatedAt` (milliseconds, as `Date.now()`) yours is.
   */
  resume?: { position: number; updatedAt?: number };
  audio?: Track;
  subtitle?: Track | false;
}

export interface PlaybackEvent {
  type: 'started' | 'progress' | 'paused' | 'resumed' | 'ended' | 'stopped';
  key: string;
  source?: string;
  group?: string;
  /** The same for every event of one opening. */
  session: number;
  /** Seconds. */
  position: number;
  duration: number;
  paused: boolean;
}

export interface Plugin {
  /** One component for all sections, or one for each id of the manifest. */
  sections?: Component<any> | Record<string, Component<any>>;
  /** What stands in the player's settings. The manifest says `"settings": true`. */
  settings?: Component<any>;
  /** What the player's search shows of a section with `"search": true`. */
  search?: Component<any>;
  /** A film chosen in the player, from the history: where it plays from now. What is returned is played. */
  open?(request: {
    key: string;
    source?: string;
    /** The player's own record of it. */
    resume: { position: number; updatedAt: number; finished: boolean } | null;
  }): Film | void | Promise<Film | void>;
  /**
   * A film of this plugin is being watched (the permission `playback`). What it returns is waited for, up to
   * 1.5 seconds when the player is quitting.
   */
  playback?(event: PlaybackEvent): void | Promise<void>;
  /** Before anything is drawn. Short: the first screen waits for it. */
  start?(): void | Promise<void>;
}

export function definePlugin(plugin: Plugin): Plugin;

/** The words of a key of `locales/`, in the viewer's language. In a component it follows a change of language. */
export function t(key: string, params?: Record<string, string | number>): string;

export const app: {
  /** `ru`, `en`, `zh`. */
  readonly locale: string;
  readonly version: string;
  /** The addresses the viewer has let the plugin reach. */
  readonly origins: readonly string[];
  /** The one they have just allowed, when that is why the plugin started. */
  readonly granted: string | undefined;
};

export const player: {
  /** Plays a film (`player.open`). Only in answer to a press of the viewer's, or as the plugin's last film ended. */
  open(film: Film): Promise<void>;
};

export const catalog: {
  /** Opens the player's own catalog at a search (`catalog.open`). */
  open(query: unknown): Promise<void>;
};

/** A short notice (`toast`). Answers whether it was shown: only while the plugin is on screen or just after a press. */
export function toast(text: string): Promise<boolean>;

/**
 * Asks the viewer to let the plugin reach an address they gave (`net`, and `"userHosts": true`). `true`: it
 * already may. `false`: they refused. When they agree **the plugin starts again** and this never answers: keep
 * what must last before you ask, and read `app.granted` in the new start.
 */
export function requestOrigin(url: string): Promise<boolean>;

/** The plugin's log, in the player's settings. */
export const log: Record<'info' | 'warn' | 'error', (...parts: unknown[]) => void>;

export interface Store {
  get(key: string): Promise<any>;
  /** Anything JSON can hold. `undefined` removes it. */
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  all(): Promise<Record<string, any>>;
}

/** Kept on this computer, up to 1 MiB (`storage`); `synced` for what may follow the viewer, up to 64 KiB (`storage.synced`). */
export const storage: Store & { readonly synced: Store };

/** Kept in the system's keychain, up to 2 KiB each (`secrets`): a token. Never a thing to show or log. */
export const secrets: {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

/** The place this component is drawn in. Call it while the component is set up. */
export function view(): {
  /** The name over the page. */
  title(text: string): void;
  /** The whole page is loading. */
  busy(on: boolean): void;
};
