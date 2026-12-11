// 端對端測試：真實伺服器 + Colyseus 連線，跑完各玩法從建立到揭曉的流程。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { Image } from 'imagescript';
import { call, connect, http, newPlayer, rejects, startServer, upload, waitFor, type TestPlayer, type TestServer } from './helpers.ts';

let server: TestServer;
before(async () => { server = await startServer(); });
after(async () => { await server.stop(); });

async function setup(mode: string, names: string[], settings: Record<string, unknown> = {}) {
  const players: TestPlayer[] = [];
  for (const name of names) players.push(await newPlayer(server.base, name));
  const created = await http(server.base, players[0], 'create_room', { p_name: `${mode} 測試`, p_mode: mode, p_max_players: names.length, p_request_id: randomUUID(), p_settings: settings, p_nickname: names[0] });
  for (const p of players.slice(1)) await http(server.base, p, 'join_room', { p_join_code: created.join_code.toLowerCase(), p_nickname: p.name });
  const rooms = [];
  for (const p of players) rooms.push(await connect(server.base, p, created.room_id));
  return { id: created.room_id as string, code: created.join_code as string, players, rooms };
}

describe('身分與房間', () => {
  test('建立、重送同一請求不會重複建立、邀請碼加入', async () => {
    const host = await newPlayer(server.base, '房主');
    const requestId = randomUUID(), args = { p_name: '聖誕', p_mode: 'zhuyin', p_max_players: 3, p_request_id: requestId };
    const a = await http(server.base, host, 'create_room', args), b = await http(server.base, host, 'create_room', args);
    assert.equal(a.room_id, b.room_id);
    await rejects(http(server.base, host, 'create_room', { ...args, p_name: '不同' }), 'VALIDATION_FAILED');
    const friend = await newPlayer(server.base, '朋友');
    await rejects(http(server.base, friend, 'join_room', { p_join_code: 'ZZZZZZZZ', p_nickname: '朋友' }), 'INVALID_JOIN_CODE');
    const joined = await http(server.base, friend, 'join_room', { p_join_code: a.join_code, p_nickname: '朋友' });
    assert.equal(joined.room_id, a.room_id);
    const list = await http(server.base, friend, 'get_my_rooms', { p_filter: 'active' });
    assert.equal(list.rooms[0].id, a.room_id);
  });

  test('不是成員不能連進房間，也不能透過自己的房間操作別人的房間', async () => {
    const { id, rooms } = await setup('keyword', ['甲', '乙']);
    const outsider = await newPlayer(server.base, '路人');
    await assert.rejects(connect(server.base, outsider, id));
    const other = await setup('keyword', ['丙', '丁']);
    await rejects(call(rooms[0].room, 'get_room_state', { p_room_id: other.id }), 'ROOM_NOT_FOUND_OR_FORBIDDEN');
    await rejects(http(server.base, outsider, 'get_room_state', { p_room_id: id }), 'ROOM_NOT_FOUND_OR_FORBIDDEN');
  });

  test('即時推送：有人準備好時，其他人立即收到新狀態；只有房主看得到邀請碼', async () => {
    const { id, rooms } = await setup('emoji', ['甲', '乙', '丙']);
    await waitFor(() => rooms[2].states.length > 0);
    const before = rooms[2].states.length;
    await call(rooms[1].room, 'set_member_ready', { p_room_id: id, p_ready: true });
    await waitFor(() => rooms[2].states.length > before);
    const latest = rooms[2].states.at(-1).data;
    assert.equal(latest.members.find((m: any) => m.nickname === '乙').is_ready, true);
    assert.equal(latest.room.join_code, null);
    assert.match(rooms[0].states.at(-1).data.room.join_code, /^[A-Z2-9]{8}$/);
  });

  test('房主移除成員後，對方不能再加入或連線', async () => {
    const { id, code, players, rooms } = await setup('keyword', ['甲', '乙']);
    const state = await call(rooms[0].room, 'get_room_state', { p_room_id: id });
    const target = state.members.find((m: any) => m.nickname === '乙');
    await call(rooms[0].room, 'remove_member', { p_room_id: id, p_member_id: target.id });
    await rejects(http(server.base, players[1], 'join_room', { p_join_code: code, p_nickname: '乙' }), 'ROOM_UNAVAILABLE');
    await assert.rejects(connect(server.base, players[1], id));
  });
});

describe('注音猜謎', () => {
  test('注音開頭、提示必填、送禮者只看到線索，揭曉後收禮者確認', async () => {
    const { id, rooms } = await setup('zhuyin', ['甲', '乙', '丙']);
    const [host] = rooms;
    await call(host.room, 'lock_room', { p_room_id: id });
    for (const [i, r] of rooms.entries()) {
      let w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: 0, p_payload: { answer: '拉拉熊', symbols: ['ㄌˉㄌ ㄒ'] } });
      assert.deepEqual(w.payload.symbols, ['ㄌ', 'ㄌ', 'ㄒ']);
      await rejects(call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision }), 'VALIDATION_FAILED'); // 沒提示
      w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: w.revision, p_payload: { answer: '拉拉熊', symbols: ['ㄌㄌ'], hint: '療癒系' } });
      await rejects(call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision }), 'VALIDATION_FAILED'); // 字數不符
      w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: w.revision, p_payload: { answer: `拉拉熊${i}`, symbols: ['ㄌㄌㄒ'], hint: `療癒系${i}` } });
      await call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision });
    }
    await rejects(call(rooms[1].room, 'generate_assignments', { p_room_id: id }), 'HOST_ONLY');
    await call(host.room, 'generate_assignments', { p_room_id: id });
    await call(host.room, 'start_preparing', { p_room_id: id });
    for (const r of rooms) {
      const clue = await call(r.room, 'get_my_target_clue', { p_room_id: id });
      assert.deepEqual(clue.symbols, ['ㄌ', 'ㄌ', 'ㄒ']);
      assert.match(clue.hint, /^療癒系\d$/);
      assert.equal(JSON.stringify(clue).includes('拉拉熊'), false);
      const a = await call(r.room, 'get_my_assignment', { p_room_id: id });
      await call(r.room, 'submit_guess', { p_room_id: id, p_expected_revision: 0, p_guess_text: '拉拉熊' });
      await call(r.room, 'mark_gift_ready', { p_room_id: id, p_ready: true });
      assert.ok(a.receiver.nickname);
    }
    const state = await call(rooms[1].room, 'get_room_state', { p_room_id: id });
    const other = state.members.find((m: any) => m.id !== state.my_member.id);
    await call(rooms[1].room, 'submit_sender_guess', { p_room_id: id, p_guessed_giver_id: other.id });
    await call(host.room, 'begin_exchange', { p_room_id: id });
    const history = await call(host.room, 'reveal_results', { p_room_id: id, p_confirm_early: true });
    assert.equal(history.assignments.length, 3);
    assert.match(history.assignments[0].wish.answer, /^拉拉熊\d$/);
    // 收禮者確認送禮者是否猜中。
    const me = (await call(rooms[2].room, 'get_room_state', { p_room_id: id })).my_member.id;
    const mine = history.assignments.find((x: any) => x.receiver.id === me);
    await call(rooms[2].room, 'confirm_guess_accuracy', { p_room_id: id, p_assignment_id: mine.assignment_id, p_is_correct: true });
    const after = await call(rooms[2].room, 'get_room_history', { p_room_id: id });
    assert.equal(after.assignments.find((x: any) => x.receiver.id === me).guess.is_correct, true);
    await call(host.room, 'archive_room', { p_room_id: id });
  });
});

describe('其他玩法', () => {
  test('天堂地獄：鎖定即分配、各自抽籤、重抽結果不變、揭曉', async () => {
    const { id, rooms } = await setup('heaven-hell', ['甲', '乙', '丙']);
    const state = await call(rooms[0].room, 'lock_room', { p_room_id: id });
    assert.equal(state.room.status, 'drawing');
    await rejects(call(rooms[0].room, 'begin_exchange', { p_room_id: id }), 'DRAWS_INCOMPLETE');
    for (const r of rooms) {
      const labels = await call(r.room, 'get_my_gift_labels', { p_room_id: id });
      assert.deepEqual(labels.gifts.map((g: any) => g.gift_type), ['heaven', 'hell']);
      await call(r.room, 'update_my_gift', { p_room_id: id, p_gift_type: 'heaven', p_description: '好東西' });
      const first = await call(r.room, 'draw_heaven_hell', { p_room_id: id });
      const again = await call(r.room, 'draw_heaven_hell', { p_room_id: id });
      assert.deepEqual(first, again);
      assert.match(first.heaven.label, /^H0\d$/);
    }
    await call(rooms[0].room, 'begin_exchange', { p_room_id: id });
    const history = await call(rooms[0].room, 'reveal_results', { p_room_id: id });
    assert.equal(history.gifts.length, 6);
    for (const g of history.gifts) assert.notEqual(g.owner.id, g.recipient.id);
  });

  test('匿名願望池：商品圖片、權限、猜商品、自動判定對錯', async () => {
    const { id, players, rooms } = await setup('anonymous-wishlist', ['甲', '乙']);
    await call(rooms[0].room, 'lock_room', { p_room_id: id });
    const png = await new Image(48, 32).fill(0x345a46ff).encodePNG();
    let assetOf0 = '';
    for (const [i, r] of rooms.entries()) {
      let w = await call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: 0, p_payload: { items: [{ product_name: `杯子${i}`, product_url: `https://example.com/${i}`, price: 500 }] } });
      await rejects(call(r.room, 'save_wish', { p_room_id: id, p_expected_revision: w.revision, p_payload: { items: [{ product_name: 'x', product_url: 'javascript:alert(1)' }] } }), 'VALIDATION_FAILED');
      const item = w.payload.items[0];
      const media = await upload(server.base, players[i], { room: id, purpose: 'wishlist-image', resource: item.id, revision: w.revision }, png, 'image/png');
      if (i === 0) assetOf0 = media.asset_id;
      w = await call(r.room, 'get_my_wish', { p_room_id: id });
      assert.equal(w.payload.items[0].image_asset_id, media.asset_id);
      await call(r.room, 'submit_wish', { p_room_id: id, p_expected_revision: w.revision });
    }
    // 配對前，別人不能看我的商品圖。
    const blocked = await fetch(`${server.base}/api/media/${id}/${assetOf0}`, { headers: { authorization: `Bearer ${players[1].token}` } });
    assert.equal(blocked.status, 403);
    await call(rooms[0].room, 'generate_assignments', { p_room_id: id });
    await call(rooms[0].room, 'start_preparing', { p_room_id: id });
    const visible = await fetch(`${server.base}/api/media/${id}/${assetOf0}`, { headers: { authorization: `Bearer ${players[1].token}` } });
    assert.equal(visible.status, 200);
    assert.equal(visible.headers.get('content-type'), 'image/png');
    for (const r of rooms) {
      const pool = await call(r.room, 'get_anonymous_wishlist', { p_room_id: id });
      const mine = (await call(r.room, 'get_my_wish', { p_room_id: id })).payload.items[0].id;
      const other = pool.items.find((x: any) => x.id !== mine);
      await rejects(call(r.room, 'submit_guess', { p_room_id: id, p_expected_revision: 0, p_wishlist_item_id: mine }), 'VALIDATION_FAILED');
      await call(r.room, 'submit_guess', { p_room_id: id, p_expected_revision: 0, p_wishlist_item_id: other.id });
    }
    await call(rooms[0].room, 'begin_exchange', { p_room_id: id, p_confirm_incomplete: true });
    const history = await call(rooms[0].room, 'reveal_results', { p_room_id: id });
    assert.ok(history.assignments.every((x: any) => x.guess.is_correct === true));
  });

  test('你畫我猜：筆畫草稿、提交畫作 PNG、只有負責的送禮者看得到', async () => {
    const { id, players, rooms } = await setup('draw-wishlist', ['甲', '乙', '丙']);
    await call(rooms[0].room, 'lock_room', { p_room_id: id });
    const strokes = { version: 1, strokes: [{ tool: 'pen', color: '#28483a', width: 8, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }] }] };
    const blank = await new Image(800, 500).fill(0xffffffff).encodePNG();
    const inked = new Image(800, 500).fill(0xffffffff);
    for (let y = 100; y < 300; y++) for (let x = 100; x < 300; x++) inked.bitmap.set([0x28, 0x48, 0x3a, 0xff], (y * 800 + x) * 4);
    const ink = await inked.encodePNG();
    const assets: string[] = [];
    for (const [i, r] of rooms.entries()) {
      const saved = await call(r.room, 'save_drawing', { p_room_id: id, p_expected_revision: 0, p_answer: `耳機${i}`, p_strokes: strokes });
      await rejects(upload(server.base, players[i], { room: id, purpose: 'drawing', resource: saved.drawing_id, revision: saved.revision }, blank, 'image/png'), 'MEDIA_INVALID');
      const result = await upload(server.base, players[i], { room: id, purpose: 'drawing', resource: saved.drawing_id, revision: saved.revision }, ink, 'image/png');
      assert.equal(result.wish.status, 'submitted');
      assets.push(result.asset_id);
    }
    await call(rooms[0].room, 'generate_assignments', { p_room_id: id });
    for (const [i, r] of rooms.entries()) {
      const clue = await call(r.room, 'get_my_target_clue', { p_room_id: id });
      const receiverIndex = assets.indexOf(clue.image_asset_id);
      assert.notEqual(receiverIndex, -1);
      const ok = await fetch(`${server.base}/api/media/${id}/${clue.image_asset_id}`, { headers: { authorization: `Bearer ${players[i].token}` } });
      assert.equal(ok.status, 200);
      // 第三個人（不是自己、也不是自己的對象）看不到這張畫。
      const third = assets.findIndex((_, j) => j !== i && j !== receiverIndex);
      const denied = await fetch(`${server.base}/api/media/${id}/${assets[third]}`, { headers: { authorization: `Bearer ${players[i].token}` } });
      assert.equal(denied.status, 403);
    }
  });

  test('小天使：不收集偏好時鎖定後直接配對；Emoji 與關鍵字驗證', async () => {
    const santa = await setup('secret-santa', ['甲', '乙']);
    const state = await call(santa.rooms[0].room, 'lock_room', { p_room_id: santa.id });
    assert.equal(state.room.status, 'assigned');
    const clue = await call(santa.rooms[1].room, 'get_my_target_clue', { p_room_id: santa.id });
    assert.deepEqual(clue.interests, []);

    const emoji = await setup('emoji', ['甲', '乙']);
    await call(emoji.rooms[0].room, 'lock_room', { p_room_id: emoji.id });
    await rejects(call(emoji.rooms[0].room, 'save_wish', { p_room_id: emoji.id, p_expected_revision: 0, p_payload: { answer: '咖啡', emojis: ['not-emoji'] } }), 'VALIDATION_FAILED');
    const w = await call(emoji.rooms[0].room, 'save_wish', { p_room_id: emoji.id, p_expected_revision: 0, p_payload: { answer: '咖啡', emojis: ['☕', '👍🏽', '👨‍👩‍👧‍👦', '🇹🇼'] } });
    await call(emoji.rooms[0].room, 'submit_wish', { p_room_id: emoji.id, p_expected_revision: w.revision });

    const kw = await setup('keyword', ['甲', '乙']);
    await call(kw.rooms[0].room, 'lock_room', { p_room_id: kw.id });
    const k = await call(kw.rooms[0].room, 'save_wish', { p_room_id: kw.id, p_expected_revision: 0, p_payload: { answer: '保溫杯', keywords: ['相同', '相同', '相同'] } });
    await rejects(call(kw.rooms[0].room, 'submit_wish', { p_room_id: kw.id, p_expected_revision: k.revision }), 'VALIDATION_FAILED');
    await rejects(call(kw.rooms[0].room, 'save_wish', { p_room_id: kw.id, p_expected_revision: 0, p_payload: { answer: 'x', keywords: [] } }), 'REVISION_CONFLICT');
  });
});
