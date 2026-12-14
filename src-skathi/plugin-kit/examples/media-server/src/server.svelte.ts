// The viewer's server: where it is, the token it gave, and its calls.
import { requestOrigin, secrets, storage } from '@frameplayer/plugin';

export interface Item {
  id: string;
  title: string;
  year: number;
  minutes: number;
  genre: string;
  about: string;
  art: string;
  position: number;
  series?: boolean;
  seasons?: number;
}

export interface Episode {
  id: string;
  number: number;
  title: string;
  about: string;
  minutes: number;
  still: string;
  position: number;
}

export class SignedOut extends Error {}

class Server {
  address = $state('');
  name = $state('');
  token = $state('');
  ready = $state(false);
  hideWatched = $state(false);

  async load(): Promise<void> {
    this.address = (await storage.get('address')) ?? '';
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

  async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const answer = await fetch(this.address + path, { ...init, headers: { authorization: `Bearer ${this.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    if (answer.status === 401) throw new SignedOut('signed out');
    if (!answer.ok) throw new Error(`${answer.status} ${path}`);
    return answer.json() as Promise<T>;
  }

  /**
   * The address is kept before the player asks: once the viewer agrees, the plugin starts again with the new
   * right, and goes on from what it finds here.
   */
  async connect(address: string): Promise<void> {
    const origin = new URL(address).origin;
    await storage.set('address', origin);
    if (await requestOrigin(origin)) this.address = origin;
    else await storage.remove('address');
  }

  async forgetAddress(): Promise<void> {
    this.address = '';
    await storage.remove('address');
  }

  async signIn(name: string, password: string): Promise<void> {
    const { token, server } = await this.call<{ token: string; server: string }>('/api/login', { method: 'POST', body: JSON.stringify({ name, password }) });
    await secrets.set('token', token);
    await storage.set('name', server);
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
