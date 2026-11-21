var MAX_RESPONSE_LENGTH = 65536
var MIN_STORIES = 1
var MAX_STORIES = 15
var DEFAULT_STORIES = 10
var MIN_REFRESH_MINUTES = 5
var MAX_REFRESH_MINUTES = 120
var DEFAULT_REFRESH_MINUTES = 15
var MAX_TITLE_LENGTH = 200
var MAX_AUTHOR_LENGTH = 48
var MAX_DOMAIN_LENGTH = 80
var MAX_URL_LENGTH = 1024
var MIN_STORY_ID = 1
var MAX_STORY_ID = 1000000000
var MIN_TIMESTAMP_SEC = 1160000000
var MAX_FUTURE_SKEW_SEC = 86400
var MAX_POINTS = 1000000
var MAX_COMMENTS = 1000000

var HN_FRONT_PAGE_URL = "https://news.ycombinator.com/"
var ALGOLIA_BASE_URL = "https://hn.algolia.com/api/v1/search"

function formatter(fmt) {
  return typeof fmt === "function"
    ? fmt
    : function(v, d) { return d === undefined ? String(v) : Number(v).toFixed(d) }
}

function clampStoryCount(value) {
  var n = parseInt(String(value === undefined || value === null ? DEFAULT_STORIES : value), 10)
  if (isNaN(n)) return DEFAULT_STORIES
  return Math.max(MIN_STORIES, Math.min(MAX_STORIES, n))
}

function clampRefreshMinutes(value) {
  var n = parseInt(String(value === undefined || value === null ? DEFAULT_REFRESH_MINUTES : value), 10)
  if (isNaN(n)) return DEFAULT_REFRESH_MINUTES
  return Math.max(MIN_REFRESH_MINUTES, Math.min(MAX_REFRESH_MINUTES, n))
}

function algoliaFrontPageUrl(storyCount) {
  var count = clampStoryCount(storyCount)
  return ALGOLIA_BASE_URL
    + "?tags=front_page"
    + "&hitsPerPage=" + String(count)
    + "&attributesToRetrieve=objectID,title,url,points,num_comments,author,created_at_i"
    + "&attributesToHighlight=none"
}

// Neutralize untrusted text so Qt's AutoText rich-text detector can never
// interpret markup-shaped input (<img ...>, <script>, <a href=...>, &entity;)
// even when forwarded to a shared tooltip or notification sink.
function neutralizeMarkup(raw, maxLength) {
  var limit = typeof maxLength === "number" && maxLength > 0 ? maxLength : MAX_TITLE_LENGTH
  var s = String(raw === undefined || raw === null ? "" : raw)
  if (s === "") return ""

  // Cap raw input before regex processing.
  if (s.length > limit * 4) s = s.slice(0, limit * 4)

  // Decode common HTML entities found in HN titles before stripping markup.
  s = s
    .replace(/&quot;/gi, "\"")
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")

  // Strip HTML/XML-like tags completely and remove any remaining angle brackets
  // or entity patterns so QTextDocument::mightBeRichText() is always false.
  s = s.replace(/<[^>]*>/g, " ")
  s = s.replace(/[<>]/g, "")
  s = s.replace(/&[A-Za-z0-9#]{1,16};/g, "")

  // Remove ASCII and Unicode control characters, collapse whitespace.
  s = s.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ")
  s = s.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")

  if (s.length > limit) {
    s = s.slice(0, Math.max(1, limit - 1)).replace(/\s+$/g, "") + "…"
  }
  return s
}

function validateStoryId(rawId) {
  var s = String(rawId === undefined || rawId === null ? "" : rawId).replace(/^\s+|\s+$/g, "")
  if (!/^[1-9][0-9]{0,9}$/.test(s)) return null
  var n = parseInt(s, 10)
  if (isNaN(n) || n < MIN_STORY_ID || n > MAX_STORY_ID) return null
  return n
}

function validateCount(rawVal, maxVal) {
  var n = parseInt(String(rawVal === undefined || rawVal === null ? "0" : rawVal), 10)
  if (isNaN(n) || n < 0) return 0
  return Math.min(maxVal, n)
}

function validateTimestamp(rawTs, nowMs) {
  var n = parseInt(String(rawTs === undefined || rawTs === null ? "0" : rawTs), 10)
  if (isNaN(n) || n < MIN_TIMESTAMP_SEC) return 0
  var nowSec = Math.floor((nowMs === undefined || nowMs === null ? Date.now() : Number(nowMs)) / 1000)
  if (n > nowSec + MAX_FUTURE_SKEW_SEC) return nowSec
  return n
}

function validateHttpUrl(rawUrl) {
  var s = String(rawUrl === undefined || rawUrl === null ? "" : rawUrl).replace(/^\s+|\s+$/g, "")
  if (s === "" || s.length > MAX_URL_LENGTH) return ""
  // Reject control chars, whitespace, quotes, angle brackets, backticks, shell metachars
  if (/[\u0000-\u0020\u007F-\u009F"'<>\\`$]/.test(s)) return ""
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?:\:[0-9]{1,5})?(?:\/[^\s"'<>\\`$,]*)?$/i.test(s)) {
    // Allow standard URL characters in path/query/fragment while still forbidding unsafe chars
    if (!/^https?:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\:[0-9]{1,5})?(?:[/?#][^\u0000-\u0020\u007F-\u009F"'<>\\`$]*)?$/i.test(s)) {
      return ""
    }
  }
  return s
}

function extractDomain(validUrl) {
  var s = validateHttpUrl(validUrl)
  if (s === "") return "news.ycombinator.com"
  var match = s.match(/^https?:\/\/([^/?#:]+)/i)
  if (!match || !match[1]) return "news.ycombinator.com"
  var host = match[1].toLowerCase().replace(/^www\./, "")
  return neutralizeMarkup(host, MAX_DOMAIN_LENGTH) || "news.ycombinator.com"
}

function hnItemUrl(storyId) {
  var id = validateStoryId(storyId)
  if (id === null) return HN_FRONT_PAGE_URL
  return "https://news.ycombinator.com/item?id=" + String(id)
}

function safeStoryUrl(story) {
  if (!story || typeof story !== "object") return HN_FRONT_PAGE_URL
  var direct = validateHttpUrl(story.url)
  if (direct !== "") return direct
  return hnItemUrl(story.id)
}

function safeCommentsUrl(story) {
  if (!story || typeof story !== "object") return HN_FRONT_PAGE_URL
  return hnItemUrl(story.id)
}

function normalizeStory(rawItem, nowMs) {
  if (!rawItem || typeof rawItem !== "object") return null
  var id = validateStoryId(rawItem.objectID !== undefined ? rawItem.objectID : rawItem.id)
  if (id === null) return null

  var title = neutralizeMarkup(rawItem.title, MAX_TITLE_LENGTH)
  if (title === "") return null

  var author = neutralizeMarkup(rawItem.author !== undefined ? rawItem.author : rawItem.by, MAX_AUTHOR_LENGTH)
  if (author === "") author = "anon"

  var points = validateCount(rawItem.points !== undefined ? rawItem.points : rawItem.score, MAX_POINTS)
  var comments = validateCount(rawItem.num_comments !== undefined ? rawItem.num_comments : rawItem.descendants, MAX_COMMENTS)
  var createdAt = validateTimestamp(rawItem.created_at_i !== undefined ? rawItem.created_at_i : rawItem.time, nowMs)

  var commentsUrl = hnItemUrl(id)
  var externalUrl = validateHttpUrl(rawItem.url)
  var url = externalUrl !== "" ? externalUrl : commentsUrl
  var domain = externalUrl !== "" ? extractDomain(externalUrl) : "news.ycombinator.com"

  return {
    id: id,
    title: title,
    author: author,
    points: points,
    comments: comments,
    createdAt: createdAt,
    url: url,
    commentsUrl: commentsUrl,
    domain: domain
  }
}

function parseAlgoliaResponse(raw, maxStories, nowMs) {
  var text = String(raw === undefined || raw === null ? "" : raw)
  if (text === "" || text.length > MAX_RESPONSE_LENGTH) return []

  var limit = clampStoryCount(maxStories)
  try {
    var data = JSON.parse(text)
    if (!data || typeof data !== "object" || !Array.isArray(data.hits)) return []

    var out = []
    var seen = {}
    for (var i = 0; i < data.hits.length && out.length < limit; i++) {
      var normalized = normalizeStory(data.hits[i], nowMs)
      if (!normalized || seen[normalized.id]) continue
      seen[normalized.id] = true
      out.push(normalized)
    }
    return out
  } catch (e) {
    return []
  }
}

function relativeTime(timestampSec, nowMs, tr, tn, fmt) {
  var f = formatter(fmt)
  var ts = Number(timestampSec || 0)
  if (!isFinite(ts) || ts < MIN_TIMESTAMP_SEC) return ""
  var now = nowMs === undefined || nowMs === null ? Date.now() : Number(nowMs)
  var diff = Math.max(0, Math.floor((now - ts * 1000) / 1000))
  if (diff < 60) {
    return typeof tr === "function" ? tr("time.justNow", "just now") : "just now"
  }
  var minutes = Math.floor(diff / 60)
  if (minutes < 60) {
    var mTpl = typeof tn === "function" ? tn("time.minutesAgo", minutes, "%1m ago") : "%1m ago"
    return mTpl.replace("%1", f(minutes))
  }
  var hours = Math.floor(minutes / 60)
  if (hours < 24) {
    var hTpl = typeof tn === "function" ? tn("time.hoursAgo", hours, "%1h ago") : "%1h ago"
    return hTpl.replace("%1", f(hours))
  }
  var days = Math.floor(hours / 24)
  var dTpl = typeof tn === "function" ? tn("time.daysAgo", days, "%1d ago") : "%1d ago"
  return dTpl.replace("%1", f(days))
}

function barTooltipText(stories, tr) {
  var list = Array.isArray(stories) ? stories : []
  if (list.length > 0 && list[0] && list[0].title) {
    var safeTop = neutralizeMarkup(list[0].title, 90)
    var tpl = typeof tr === "function" ? tr("bar.tooltipTitle", "Hacker News — Top story: %1") : "Hacker News — Top story: %1"
    return neutralizeMarkup(tpl.replace("%1", safeTop), 140)
  }
  var idle = typeof tr === "function" ? tr("bar.tooltipIdle", "Hacker News — Top stories of the day") : "Hacker News — Top stories of the day"
  return neutralizeMarkup(idle, 140)
}

function commentsTooltipText(story, tn, fmt) {
  var f = formatter(fmt)
  var count = story && typeof story === "object" ? validateCount(story.comments, MAX_COMMENTS) : 0
  var tpl = typeof tn === "function"
    ? tn("story.openComments", count, count === 1 ? "Open %1 comment on Hacker News (C)" : "Open %1 comments on Hacker News (C)")
    : (count === 1 ? "Open %1 comment on Hacker News (C)" : "Open %1 comments on Hacker News (C)")
  return neutralizeMarkup(tpl.replace("%1", f(count)), 140)
}

if (typeof module !== "undefined") {
  module.exports = {
    MAX_RESPONSE_LENGTH: MAX_RESPONSE_LENGTH,
    MIN_STORIES: MIN_STORIES,
    MAX_STORIES: MAX_STORIES,
    DEFAULT_STORIES: DEFAULT_STORIES,
    MIN_REFRESH_MINUTES: MIN_REFRESH_MINUTES,
    MAX_REFRESH_MINUTES: MAX_REFRESH_MINUTES,
    DEFAULT_REFRESH_MINUTES: DEFAULT_REFRESH_MINUTES,
    MAX_TITLE_LENGTH: MAX_TITLE_LENGTH,
    MAX_AUTHOR_LENGTH: MAX_AUTHOR_LENGTH,
    MAX_DOMAIN_LENGTH: MAX_DOMAIN_LENGTH,
    MAX_URL_LENGTH: MAX_URL_LENGTH,
    HN_FRONT_PAGE_URL: HN_FRONT_PAGE_URL,
    clampStoryCount: clampStoryCount,
    clampRefreshMinutes: clampRefreshMinutes,
    algoliaFrontPageUrl: algoliaFrontPageUrl,
    neutralizeMarkup: neutralizeMarkup,
    validateStoryId: validateStoryId,
    validateCount: validateCount,
    validateTimestamp: validateTimestamp,
    validateHttpUrl: validateHttpUrl,
    extractDomain: extractDomain,
    hnItemUrl: hnItemUrl,
    safeStoryUrl: safeStoryUrl,
    safeCommentsUrl: safeCommentsUrl,
    normalizeStory: normalizeStory,
    parseAlgoliaResponse: parseAlgoliaResponse,
    relativeTime: relativeTime,
    barTooltipText: barTooltipText,
    commentsTooltipText: commentsTooltipText
  }
}
