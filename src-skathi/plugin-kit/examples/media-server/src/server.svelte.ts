// The viewer's server: where it is, the token it gave, and its calls.
import { app, requestOrigin, secrets, storage } from '@frameplayer/plugin';

export interface Item {
  id: string;
  title: string;
  year: number;
  minutes: number;
  genre: string;
  about: string;
  art: string;
  position: number;
  /** When it stopped there. */
  watched: number;
  series?: boolean;
  seasons?: number;
  /** Of an episode: its series. */
  group?: string;
}

export interface Episode {
  id: string;
  number: number;
  title: string;
  about: string;
  minutes: number;
  still: string;
  position: number;
  watched: number;
}

export class SignedOut extends Error {}

class Server {
  address = $state('');
  /** The server's own name for itself, the same at every address. */
  id = '';
  name = $state('');
  token = $state('');
  ready = $state(false);
  hideWatched = $state(false);

  async load(): Promise<void> {
    const address = (await storage.get('address')) ?? '';
    // The viewer may have taken the address back in the player's settings: then the page asks for one again.
    this.address = app.origins.includes(address) ? address : '';
    this.id = (await storage.get('id')) ?? '';
    this.name = (await storage.get('name')) ?? '';
    this.hideWatched = (await storage.get('hideWatched')) ?? false;
    this.token = (await secrets.get('token')) ?? '';
    this.ready = true;
  }

  get signedIn(): boolean {
    return this.address !== '' && this.token !== '';
  }

  picture(path: string): string {
    return this.address + path;
  }

  /**
   * Where a film is, and what the server wants with the request for it. `source` is which server: another one has
   * films under the same keys. The address would do for that, and would then stand in the player's history.
   */
  film(key: string): { source: string; url: string; headers: Record<string, string> } {
    return { source: this.id, url: `${this.address}/stream/${key}`, headers: { authorization: `Bearer ${this.token}` } };
  }

  async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const answer = await fetch(this.address + path, { ...init, headers: { authorization: `Bearer ${this.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    if (!answer.ok) {
      // Every answer is read or let go of: the ones left unread are kept, and count against the plugin's memory.
      await answer.body?.cancel();
      throw answer.status === 401 ? new SignedOut('signed out') : new Error(`${answer.status} ${path}`);
    }
    return answer.json() as Promise<T>;
  }

  /**
   * The address is kept before the player asks: once the viewer agrees, the plugin starts again with the new
   * right, and goes on from what it finds here.
   */
  async connect(address: string): Promise<void> {
    const { origin } = new URL(address);
    // The token is one server's, and is not shown to another.
    if (origin !== (await storage.get('address'))) await this.signOut();
    await storage.set('address', origin);
    try {
      if (await requestOrigin(origin)) this.address = origin;
    } finally {
      if (!this.address) await storage.remove('address');
    }
  }

  async forgetAddress(): Promise<void> {
    this.address = '';
    await storage.remove('address');
  }

  async signIn(name: string, password: string): Promise<void> {
    const { token, server, id } = await this.call<{ token: string; server: string; id: string }>('/api/login', { method: 'POST', body: JSON.stringify({ name, password }) });
    await secrets.set('token', token);
    await storage.set('name', server);
    await storage.set('id', id);
    this.id = id;
    this.name = server;
    this.token = token;
  }

  async signOut(): Promise<void> {
    this.token = '';
    await secrets.remove('token');
  }

  async setHideWatched(on: boolean): Promise<void> {
    this.hideWatched = on;
    await storage.set('hideWatched', on);
  }
}

export const server = new Server();
