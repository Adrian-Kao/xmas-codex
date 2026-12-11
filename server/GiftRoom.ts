// Colyseus 房間：一個交換禮物活動對應一個房間。
// - 只有活動中的成員能連進來（onAuth 檢查身分 token 與成員資格）。
// - 房間內所有操作走 room.request('rpc')，在伺服器上依序執行，不會互相打架。
// - 活動有變動時，主動推送每個人「自己能看的」房間狀態（秘密資料不會廣播給別人）。
import { Room, ServerError, type AuthContext, type Client } from '@colyseus/core';
import * as game from './game/logic.ts';
import type { Player } from './game/types.ts';
import { callRpc } from './rpc.ts';
import type { Store } from './store.ts';

type GiftClient = Client & { auth: { player: Player } };

export class GiftRoom extends Room {
  static store: Store;
  activityId = '';
  private unsubscribe: (() => void) | null = null;

  onCreate(options: { activityId?: unknown }) {
    if (typeof options.activityId !== 'string') throw new ServerError(400, 'VALIDATION_FAILED');
    if (!GiftRoom.store.hasActivity(options.activityId)) throw new ServerError(403, 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    this.activityId = options.activityId;
    this.autoDispose = true;
    this.unsubscribe = GiftRoom.store.onChange(this.activityId, () => this.pushState());
    this.onMessage('rpc', (client: GiftClient, message: { name?: unknown; args?: unknown }) =>
      callRpc(GiftRoom.store, client.auth.player, message?.name, message?.args, this.activityId));
  }

  onAuth(_client: Client, _options: unknown, context: AuthContext) {
    const player = GiftRoom.store.playerByToken(context.token);
    if (!player) throw new ServerError(401, 'AUTH_EXPIRED');
    try {
      GiftRoom.store.transact(this.activityId, player, false, tx => game.member(tx));
    } catch {
      throw new ServerError(403, 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    }
    return { player };
  }

  onJoin(client: GiftClient) {
    this.sendState(client);
  }

  async onDrop(client: GiftClient) {
    // 手機切到背景或網路不穩時，保留 30 秒讓同一個連線自動接回。
    await this.allowReconnection(client, 30);
  }

  onReconnect(client: GiftClient) {
    this.sendState(client);
  }

  onDispose() {
    this.unsubscribe?.();
  }

  private sendState(client: GiftClient) {
    const result = callRpc(GiftRoom.store, client.auth.player, 'get_room_state', { p_room_id: this.activityId });
    client.send('state', result);
    // 被移出或離開活動後，不再保留連線。
    if ('error' in result) client.leave();
  }

  private pushState() {
    for (const client of this.clients) this.sendState(client as GiftClient);
  }
}
