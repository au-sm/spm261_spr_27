/**
 * SPM 261 — Slide Questions & Comments
 * -------------------------------------
 * Backend for the "Question?" button embedded in the SPM261 lecture
 * decks (week3-1 and on). A student clicks it on any slide, types a
 * question or comment, and it becomes one row in this course's own
 * Google Sheet -- tagged with which deck and which slide it came from.
 * No email is sent; check the Sheet to read submissions.
 *
 * Also serves two more per-slide widgets that POST to this same endpoint:
 *  - Reaction pulse (green/yellow/red "how clear was this?") -> "Reactions" tab
 *  - Live polls (multiple-choice, embedded on specific slides) -> "PollVotes"
 *    tab, plus a doGet(?action=pollResults&pollId=...) that tallies live
 *    counts so the results bar chart can update while the poll is open.
 * See SPM261_26/questions/widgets.js for the frontend half of both.
 *
 * This is a SEPARATE, independent deployment from the SPM381 backend
 * (SPM381_26/questions/backend.gs). Each course has its own Apps
 * Script project, its own Sheet, and its own /exec URL.
 *
 * SETUP (one time)
 *  1. Create (or pick) a Google Sheet to hold SPM261 submissions.
 *     Copy its ID out of the URL: the long string between /d/ and /edit.
 *  2. script.google.com -> New project. Paste this file in. Save.
 *  3. Project Settings (gear) -> Script Properties -> add:
 *       SHEET_ID = <the Sheet ID from step 1>
 *  4. Deploy -> New deployment -> type "Web app"
 *       Execute as: Me
 *       Who has access: Anyone            <-- required so students (not signed in) can submit
 *     Deploy, authorize, copy the Web app URL (ends in /exec).
 *  5. Put that URL in SPM261_26/questions/config.js and push.
 *
 * UPDATING AN EXISTING DEPLOYMENT: paste the new code into the same
 * script project, Save, then Deploy -> Manage deployments -> pencil
 * icon on the active deployment -> Version: "New version" -> Deploy.
 * This keeps the same /exec URL, so config.js does NOT need to change.
 * Changing SHEET_ID only changes where FUTURE rows go -- it never
 * touches rows already sitting in any Sheet.
 *
 * No triggers, no cron. Every submission is a synchronous doPost that
 * appends one row. Open the Sheet any time to read the full history --
 * newest at the bottom, or add a filter/sort to read by deck or slide.
 */

var PROPS = PropertiesService.getScriptProperties();

function doGet(e){
  var action = e && e.parameter && e.parameter.action;
  if (action === 'pollResults') return json_(pollResults_(e.parameter));
  // Visiting the deployed URL directly in a browser should show this,
  // confirming the backend is live before you wire up the frontend.
  return json_({ ok: true, msg: 'SPM261 questions backend is live. POST a question to submit one.' });
}

function doPost(e){
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) {}
  var type = body.type || 'question';
  if (type === 'reaction') return json_(handleReaction_(body));
  if (type === 'poll_vote') return json_(handlePollVote_(body));
  if (type === 'poll_reset') return json_(handlePollReset_(body));
  if (type === 'preview') return json_(handlePreview_(body));
  return json_(handle_(body));
}

function handle_(body){
  var lock = LockService.getScriptLock();
  try { lock.waitLock(9000); } catch (err) { return { ok: false, error: 'busy' }; }
  try {
    var text = String(body.question || '').trim().slice(0, 4000);
    if (!text) return { ok: false, error: 'empty_question' };

    var deck = String(body.deck || '').slice(0, 160);
    var slideIndex = body.slideIndex === '' || body.slideIndex == null ? '' : Number(body.slideIndex);
    var slideTitle = String(body.slideTitle || '').slice(0, 200);
    var name = String(body.name || 'Anonymous').trim().slice(0, 120) || 'Anonymous';

    appendRow_([new Date(), deck, slideIndex, slideTitle, text, name]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function appendRow_(row){
  var id = PROPS.getProperty('SHEET_ID');
  if (!id) throw new Error('Missing Script Property SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('Questions') || ss.insertSheet('Questions');
  if (sh.getLastRow() === 0) {
    sh.appendRow(['When', 'Deck', 'Slide #', 'Slide Title', 'Question / Comment', 'Name']);
    sh.setFrozenRows(1);
  }
  sh.appendRow(row);
}

/**
 * Reaction pulse: one click, no name/text, logs which of green/yellow/red
 * a student tapped on the current slide. Lower friction than a written
 * question, so it's a wider signal of "is the room following along."
 */
function handleReaction_(body){
  var lock = LockService.getScriptLock();
  try { lock.waitLock(9000); } catch (err) { return { ok: false, error: 'busy' }; }
  try {
    var reaction = String(body.reaction || '').slice(0, 20);
    if (['green', 'yellow', 'red'].indexOf(reaction) === -1) return { ok: false, error: 'bad_reaction' };

    var deck = String(body.deck || '').slice(0, 160);
    var slideIndex = body.slideIndex === '' || body.slideIndex == null ? '' : Number(body.slideIndex);
    var slideTitle = String(body.slideTitle || '').slice(0, 200);

    appendReactionRow_([new Date(), deck, slideIndex, slideTitle, reaction]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function appendReactionRow_(row){
  var id = PROPS.getProperty('SHEET_ID');
  if (!id) throw new Error('Missing Script Property SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('Reactions') || ss.insertSheet('Reactions');
  if (sh.getLastRow() === 0) {
    sh.appendRow(['When', 'Deck', 'Slide #', 'Slide Title', 'Reaction']);
    sh.setFrozenRows(1);
  }
  sh.appendRow(row);
}

/**
 * Live polls: a slide can carry a multiple-choice question (defined in the
 * deck's own window.SLIDE_POLLS, not here). A vote is one row; doGet's
 * pollResults_ tallies rows for that pollId into live counts so every
 * viewer on that slide sees the bar chart update as votes come in. Voting
 * twice from the same browser is blocked client-side (localStorage), not
 * server-side -- consistent with the rest of this system having no login.
 */
function handlePollVote_(body){
  var lock = LockService.getScriptLock();
  try { lock.waitLock(9000); } catch (err) { return { ok: false, error: 'busy' }; }
  try {
    var pollId = String(body.pollId || '').slice(0, 120);
    if (!pollId) return { ok: false, error: 'missing_poll' };
    var optionIndex = Number(body.optionIndex);
    if (!(optionIndex >= 0)) return { ok: false, error: 'bad_option' };

    var deck = String(body.deck || '').slice(0, 160);
    var slideIndex = body.slideIndex === '' || body.slideIndex == null ? '' : Number(body.slideIndex);
    var question = String(body.question || '').slice(0, 300);
    var optionText = String(body.optionText || '').slice(0, 200);

    appendPollRow_([new Date(), deck, slideIndex, pollId, question, optionIndex, optionText]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function appendPollRow_(row){
  var id = PROPS.getProperty('SHEET_ID');
  if (!id) throw new Error('Missing Script Property SHEET_ID');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('PollVotes') || ss.insertSheet('PollVotes');
  if (sh.getLastRow() === 0) {
    sh.appendRow(['When', 'Deck', 'Slide #', 'Poll ID', 'Question', 'Option #', 'Option Text']);
    sh.setFrozenRows(1);
  }
  sh.appendRow(row);
}

/**
 * Resets a poll for reuse across another class section, WITHOUT deleting
 * any vote history. Appends a marker row to the "PollResets" tab; pollResults_
 * only counts PollVotes rows timestamped after a pollId's latest reset, so
 * every earlier section's votes stay in the Sheet for the record but drop
 * out of the live tally. Anyone with the deck open can trigger this (no
 * login in this system) -- the frontend gates it behind a confirm dialog,
 * not a real permission check.
 */
function handlePollReset_(body){
  var lock = LockService.getScriptLock();
  try { lock.waitLock(9000); } catch (err) { return { ok: false, error: 'busy' }; }
  try {
    var pollId = String(body.pollId || '').slice(0, 120);
    if (!pollId) return { ok: false, error: 'missing_poll' };

    var id = PROPS.getProperty('SHEET_ID');
    if (!id) throw new Error('Missing Script Property SHEET_ID');
    var ss = SpreadsheetApp.openById(id);
    var sh = ss.getSheetByName('PollResets') || ss.insertSheet('PollResets');
    if (sh.getLastRow() === 0) {
      sh.appendRow(['When', 'Poll ID']);
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), pollId]);

    CacheService.getScriptCache().remove('pollres_' + pollId);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Tallies votes for one pollId into {"0": n, "1": n, ...} counts, counting
 * only votes cast after that pollId's most recent reset marker (if any).
 * Cached for a few seconds so a whole class polling every ~3s during a
 * live vote doesn't hammer the Sheet with a full read on every request.
 */
function pollResults_(params){
  var pollId = String((params && params.pollId) || '').slice(0, 120);
  if (!pollId) return { ok: false, error: 'missing_poll' };

  var cache = CacheService.getScriptCache();
  var cacheKey = 'pollres_' + pollId;
  var hit = cache.get(cacheKey);
  if (hit) return JSON.parse(hit);

  var id = PROPS.getProperty('SHEET_ID');
  if (!id) return { ok: false, error: 'not_configured' };
  var ss = SpreadsheetApp.openById(id);

  var cutoff = 0;
  var resetSh = ss.getSheetByName('PollResets');
  if (resetSh && resetSh.getLastRow() > 1) {
    var resets = resetSh.getRange(2, 1, resetSh.getLastRow() - 1, 2).getValues();
    for (var r = 0; r < resets.length; r++) {
      if (String(resets[r][1]) === pollId) {
        var t = new Date(resets[r][0]).getTime();
        if (t > cutoff) cutoff = t;
      }
    }
  }

  var sh = ss.getSheetByName('PollVotes');
  var counts = {};
  var total = 0;
  if (sh && sh.getLastRow() > 1) {
    var data = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][3]) === pollId && new Date(data[i][0]).getTime() > cutoff) {
        var opt = String(data[i][5]);
        counts[opt] = (counts[opt] || 0) + 1;
        total++;
      }
    }
  }
  var result = { ok: true, pollId: pollId, total: total, counts: counts };
  cache.put(cacheKey, JSON.stringify(result), 3);
  return result;
}

function json_(obj){
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* =====================================================================
 * PREVIEW MODE (gated slides) -- tabs "PreviewLog", "PreviewSummary"
 * ---------------------------------------------------------------------
 * The deck sends {type:'preview', event:'slide'|'complete', ...}.
 *  - 'slide'    -> one row per finished slide in PreviewLog
 *  - 'complete' -> one row per finished deck in PreviewSummary, with a
 *                  rule-based score (out of 10) filled in right away.
 * AI SCORING (optional): add Script Property ANTHROPIC_API_KEY, then run
 * scorePreviewsWithAI() from the editor (or run setupHourlyScoring() once
 * to do it automatically every hour). It fills the AI columns for every
 * summary row that doesn't have an AI score yet. Scores are suggestions:
 * type "yes" in the "Approved" column for the ones you accept.
 * ===================================================================== */

var PREVIEW_LOG_HEAD = ['When','Deck','Username','Name','Session','Slide #','Slide Title','Check','Question','Answer','Correct?','Rating','Seconds'];
var PREVIEW_SUM_HEAD = ['When','Deck','Username','Name','Session','Slides done','Total slides','Minutes (visible)','MC correct','MC total','Written answers','Rule score /10','AI score /10','AI effort','AI flags','AI reason','Approved','Detail (JSON)'];

function previewSheet_(name, head){
  var id = (PROPS.getProperty('SHEET_ID') || (typeof SPRING27_SHEET_ID !== 'undefined' ? SPRING27_SHEET_ID : ''));
  if (!id) throw new Error('Missing Sheet ID');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0){ sh.appendRow(head); sh.setFrozenRows(1); }
  return sh;
}

function cut_(v, n){ return String(v == null ? '' : v).slice(0, n); }

function handlePreview_(body){
  var lock = LockService.getScriptLock();
  try { lock.waitLock(9000); } catch (err) { return { ok: false, error: 'busy' }; }
  try {
    var deck = cut_(body.deck, 160), user = cut_(body.username, 60).toLowerCase(), name = cut_(body.name, 120), sess = cut_(body.session, 40);
    if (!user) return { ok: false, error: 'no_user' };
    if (body.event === 'slide'){
      previewSheet_('PreviewLog', PREVIEW_LOG_HEAD).appendRow([new Date(), deck, user, name, sess,
        Number(body.slide) || '', cut_(body.title, 160), cut_(body.kind, 10), cut_(body.question, 300), cut_(body.answer, 1500),
        body.kind === 'quiz' ? (body.firstScore + '/' + body.outOf + ' first try') : body.correct === true ? 'yes' : body.correct === false ? 'no' : '',
        cut_(body.rating, 12), Number(body.seconds) || 0]);
      return { ok: true };
    }
    if (body.event === 'complete'){
      var recs = Array.isArray(body.records) ? body.records.slice(0, 120) : [];
      var total = Number(body.totalSlides) || recs.length;
      var mcStats = mcStats_(recs);
      var mc = { length: mcStats.total };
      var mcRight = mcStats.right;
      var written = recs.filter(function(r){ return r.kind === 'text'; });
      var secs = recs.reduce(function(s, r){ return s + (Number(r.seconds) || 0); }, 0);
      var detail = JSON.stringify(recs.map(function(r){
        return { s: r.slide, t: cut_(r.title, 80), k: r.kind, sec: r.seconds, q: cut_(r.question, 200), a: cut_(r.answer, 800), ok: r.correct, r: r.rating,
                 quizFirst: r.firstScore, quizOutOf: r.outOf, quizTries: r.attempts };
      })).slice(0, 45000);
      previewSheet_('PreviewSummary', PREVIEW_SUM_HEAD).appendRow([new Date(), deck, user, name, sess,
        recs.length, total, Math.round(secs / 6) / 10, mcRight, mc.length, written.length,
        ruleScore_(recs, total), '', '', '', '', '', detail]);
      return { ok: true };
    }
    return { ok: false, error: 'bad_event' };
  } finally {
    lock.releaseLock();
  }
}

/* Rule score /10: completion 5, multiple-choice accuracy 3, written answers 2. */
function ruleScore_(recs, total){
  var done = Math.min(1, recs.length / Math.max(1, total));
  var st = mcStats_(recs);
  var acc = st.total ? st.right / st.total : 1;
  var wr = recs.filter(function(r){ return r.kind === 'text'; });
  var wq = wr.length ? wr.filter(function(r){ return String(r.answer || '').trim().split(/\s+/).length >= 5; }).length / wr.length : 1;
  return Math.round((done * 5 + acc * 3 + wq * 2) * 10) / 10;
}

/* Multiple-choice accuracy on FIRST tries: single questions plus every question in a reading quiz. */
function mcStats_(recs){
  var right = 0, total = 0;
  recs.forEach(function(r){
    if (r.kind === 'mc'){ total += 1; if (r.correct === true) right += 1; }
    if (r.kind === 'quiz'){ total += Number(r.outOf) || 0; right += Number(r.firstScore) || 0; }
  });
  return { right: right, total: total };
}

var AI_MODEL = 'claude-opus-5-5';

function scorePreviewsWithAI(){
  var key = PROPS.getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('Add Script Property ANTHROPIC_API_KEY first.');
  var sh = previewSheet_('PreviewSummary', PREVIEW_SUM_HEAD);
  var last = sh.getLastRow(); if (last < 2) return;
  var data = sh.getRange(2, 1, last - 1, PREVIEW_SUM_HEAD.length).getValues();
  var col = function(h){ return PREVIEW_SUM_HEAD.indexOf(h); };
  var started = Date.now();
  for (var i = 0; i < data.length; i++){
    if (Date.now() - started > 5 * 60 * 1000) break;            // stay under the 6-minute Apps Script limit
    var row = data[i];
    if (row[col('AI score /10')] !== '' ) continue;
    try {
      var out = callClaudeScore_(key, row, col);
      sh.getRange(i + 2, col('AI score /10') + 1, 1, 4).setValues([[out.score, out.effort, (out.flags || []).join('; '), out.reason]]);
    } catch (err) {
      sh.getRange(i + 2, col('AI reason') + 1).setValue('AI error: ' + String(err).slice(0, 300));
    }
  }
}

function callClaudeScore_(key, row, col){
  var system =
    'You grade how well a college student previewed an Introduction to Sport Management lecture deck before class. ' +
    'The deck forced one small check per slide (multiple choice, short written answer, or clarity rating) and a minimum reading time, ' +
    'so completion alone is not proof of effort. Reading quizzes needed 80% to pass and could be retried; quizFirst is the first-try score and quizTries the number of tries. ' +
    'Score out of 10: completion 5 points, multiple-choice accuracy on first tries 3 points, ' +
    'quality and effort of written answers 2 points. Lower the written-answer points for blank-like, copied-from-the-question, ' +
    'off-topic or one-word answers. Flag possible rushing when most slides took only the minimum time and written answers are thin. ' +
    'Be fair and brief. The reason is one or two plain sentences the instructor can read quickly.';
  var user =
    'Deck: ' + row[col('Deck')] + '\nSlides done: ' + row[col('Slides done')] + ' of ' + row[col('Total slides')] +
    '\nVisible minutes: ' + row[col('Minutes (visible)')] + '\nMultiple choice correct: ' + row[col('MC correct')] + ' of ' + row[col('MC total')] +
    '\nRule-based score: ' + row[col('Rule score /10')] +
    '\nPer-slide record (s=slide, k=check type, sec=seconds, q=question, a=answer, ok=correct, r=rating):\n' + row[col('Detail (JSON)')];
  var payload = {
    model: AI_MODEL,
    max_tokens: 2000,
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: {
        type: 'object',
        properties: {
          score: { type: 'number' },
          effort: { type: 'string', enum: ['high', 'adequate', 'low'] },
          flags: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string' }
        },
        required: ['score', 'effort', 'flags', 'reason'],
        additionalProperties: false
      } }
    },
    fallbacks: 'default',
    system: system,
    messages: [{ role: 'user', content: user }]
  };
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    payload: JSON.stringify(payload)
  });
  var code = res.getResponseCode(), body = JSON.parse(res.getContentText());
  if (code !== 200) throw new Error('HTTP ' + code + ' ' + (body.error && body.error.message || ''));
  if (body.stop_reason === 'refusal') throw new Error('declined');
  var text = (body.content || []).filter(function(b){ return b.type === 'text'; }).map(function(b){ return b.text; }).join('');
  var out = JSON.parse(text);
  out.score = Math.max(0, Math.min(10, Math.round(Number(out.score) * 10) / 10));
  return out;
}

function setupHourlyScoring(){
  ScriptApp.getProjectTriggers().forEach(function(t){ if (t.getHandlerFunction() === 'scorePreviewsWithAI') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('scorePreviewsWithAI').timeBased().everyHours(1).create();
}
