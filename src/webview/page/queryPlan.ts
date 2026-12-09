// ページの中で、画面を開いたときの DB の問い合わせ（Db.getData）を先読みする（覚え書きは src/webview/queryPlanCache.ts）。
//
// EZCraft の画面は、開くと Db.getData で SQL を十数本出す（勤怠 TiMS は 19 本）。1本はサーバーで 30〜80ms と速いが、
// ページは前の返事を待ってから次を出し、半分ほどは同期の通信（返事が来るまでページ全体が止まる）なので、
// 往復の待ちが積み重なって 1 秒を超えていた（2026-12-08 にシミュレーターで測った）。
// 同じ画面を同じ引数で開けば、出す SQL は同じ並びになる（日付の入った SQL は、日が変わると変わる）。そこで:
//   - 開いたときに出た SELECT の並びを、アプリに知らせて覚えてもらう（queryPlan の知らせ）。同期で出たものを前に置く
//     （サーバーは同時に十数本ずつしか答えないので、ページが止まって待つものから先に揃える）
//   - 次に開くときは、その並びを受け取っておき、ページが最初の問い合わせを出した時点で、残りをまとめて同時に出す
//     （それより前は、問い合わせに要る画面の権限の情報がまだ揃っていない）
//   - そのあとページが同じ SQL を出したら、先に出したものの返事で答える。同期の問い合わせには、返事が届いていれば
//     その場で答え、まだなら、ふつうに問い合わせる
// データはいつもその場でサーバーから読む（前に開いたときの返事は使わない）。並びと違う SQL は、ふつうに問い合わせる。
// 書き込みの通信が始まったら、まだ使っていない先読みの返事は捨てる（書く前の返事を、書いたあとの問い合わせに渡さないように）。
// 先読みの返事を使えるのは、出してから少しのあいだだけ（READY_MS）。

/** 覚えて先読みする SQL の数・1本の長さの上限（src/webview/bridge.ts の queryPlan と同じ） */
export const PLAN_MAX = 40;
export const SQL_MAX = 4000;

/** ページが動き出す前に入れる。plan は、前にこの画面を開いたときの SQL の並び（なければ null） */
export function queryPlanJs(plan: string[] | null): string {
  return `(function () {
  if (window.__myappQueryPlan) return;
  var stats = window.__myappQueryPlan = { planned: 0, served: 0, missed: 0 };
  var plan = ${plan ? JSON.stringify(plan) : 'null'};
  var PLAN_MAX = ${PLAN_MAX};
  var SQL_MAX = ${SQL_MAX};
  var RECORD_MS = 8000; // 開いてから、出した SQL を覚える長さ
  var READY_MS = 4000; // 先読みの返事を使える長さ（出してから）
  var isSelect = function (sql) { return typeof sql === 'string' && sql.length <= SQL_MAX && /^\\s*select\\s/i.test(sql); };
  var pending = []; // 先読みした問い合わせ: { sql, promise, ok, value, used }
  var startedAt = 0;
  var drop = function () { pending.forEach(function (p) { p.used = true; }); pending = []; };

  // 読み出し（getData）と、画面の定義・参照モードの問い合わせのほかの通信が始まったら、書き込みかもしれないので先読みを捨てる
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (pending.length && !/\\/(procedure\\/BigData\\/getData|RunApp\\/initApp|user\\/getRefMode)\\//i.test(String(url))) drop();
    return open.apply(this, arguments);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var Db;
    try { Db = FALCON.apps.procedure.Db; } catch (e) { return; }
    if (!Db || typeof Db.getData !== 'function') return;
    var original = Db.getData;
    var loadedAt = Date.now();
    var seen = []; // 出た SQL: { sql, sync }
    var timer = 0;
    var report = function () {
      var sqls = seen.filter(function (s) { return s.sync; }).concat(seen.filter(function (s) { return !s.sync; })).map(function (s) { return s.sql; });
      try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'queryPlan', sqls: sqls })); } catch (e) {}
    };
    var prefetch = function (first) {
      if (!plan || !plan.length) return;
      var skip = first;
      startedAt = Date.now();
      plan.forEach(function (sql) {
        if (sql === skip) { skip = null; return; } // いまページが出した1本は、ページのぶんを使う
        if (!isSelect(sql)) return;
        var entry = { sql: sql, ok: false, value: null, used: false, promise: null };
        try {
          entry.promise = original.call(Db, sql, true);
          entry.promise.done(function (value) { entry.ok = true; entry.value = value; });
        } catch (e) { return; }
        pending.push(entry);
        stats.planned++;
      });
      plan = null;
    };
    Db.getData = function (sql, async) {
      var recording = Date.now() - loadedAt < RECORD_MS;
      if (recording && isSelect(sql) && seen.length < PLAN_MAX) {
        seen.push({ sql: sql, sync: async === false });
        clearTimeout(timer);
        timer = setTimeout(report, 400);
      }
      if (plan) {
        // 最初の問い合わせ: ページのぶんを先に出してから、残りを出す。同期の問い合わせは返事まで止まるので、残りを先に出す
        if (async === false) prefetch(sql);
        else {
          var result = original.apply(this, arguments);
          prefetch(sql);
          if (recording) stats.missed++;
          return result;
        }
      }
      if (pending.length && Date.now() - startedAt > READY_MS) drop();
      for (var i = 0; i < pending.length; i++) {
        var p = pending[i];
        if (p.used || p.sql !== sql) continue;
        p.used = true;
        pending.splice(i, 1);
        if (async !== false) { stats.served++; return p.promise; }
        if (p.ok) { stats.served++; return p.value; }
        break; // 同期の問い合わせで、返事がまだ: ふつうに問い合わせる
      }
      if (recording) stats.missed++;
      return original.apply(this, arguments);
    };
  });
})();
true;
`;
}
