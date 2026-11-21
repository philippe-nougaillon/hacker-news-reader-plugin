var assert = require("assert")
var fs = require("fs")
var path = require("path")
var Model = require("./Model.js")

// 1. Markup neutralization regression coverage
;(function testNeutralizeMarkup() {
  var tracker = 'Show HN: <img src="https://example.invalid/tracker"> &lt;script&gt;alert(1)&lt;/script&gt; <b>bold</b>'
  var cleaned = Model.neutralizeMarkup(tracker)
  assert.strictEqual(cleaned.indexOf("<"), -1, "angle brackets must be stripped")
  assert.strictEqual(cleaned.indexOf(">"), -1, "closing angle brackets must be stripped")
  assert.strictEqual(cleaned.indexOf("<img"), -1, "img tag must be removed")
  assert.strictEqual(cleaned.indexOf("<script"), -1, "decoded script tag must be removed")
  assert.strictEqual(cleaned, "Show HN: alert(1) bold")

  // Unclosed tag / stray brackets / rich-text entities
  var unclosed = 'Title with <a href="https://evil.invalid" and &nbsp; &#x3c;img&#x3e;'
  var cleanedUnclosed = Model.neutralizeMarkup(unclosed)
  assert.strictEqual(cleanedUnclosed.indexOf("<"), -1)
  assert.strictEqual(cleanedUnclosed.indexOf(">"), -1)
  assert.strictEqual(/&[A-Za-z0-9#]+;/.test(cleanedUnclosed), false)

  // Length bounding
  var longTitle = new Array(500).join("A")
  var bounded = Model.neutralizeMarkup(longTitle, 50)
  assert.ok(bounded.length <= 50, "neutralized text must obey maxLength")
})()

// 2. Shared tooltip & sink regression coverage for markup-shaped input
;(function testTooltipSinksNeutralizeMarkup() {
  var maliciousStories = [
    {
      id: 12345,
      title: '<img src="https://example.invalid/tracker"><b>Top Story</b>',
      comments: 42
    }
  ]
  var barTip = Model.barTooltipText(maliciousStories, function(_k, _fb) {
    return '<b>Hacker News</b> — Top story: %1 <img src="https://example.invalid/t">'
  })
  assert.strictEqual(barTip.indexOf("<"), -1, "barTooltipText must neutralize markup in both story and template")
  assert.strictEqual(barTip.indexOf(">"), -1)

  var commentTip = Model.commentsTooltipText(maliciousStories[0], function(_k, _c, _fb) {
    return '<a href="https://example.invalid">%1</a> comments'
  })
  assert.strictEqual(commentTip.indexOf("<"), -1, "commentsTooltipText must neutralize markup")
  assert.strictEqual(commentTip.indexOf(">"), -1)
})()

// 3. URL validation & shell-injection prevention
;(function testUrlValidation() {
  assert.strictEqual(Model.validateHttpUrl("https://news.ycombinator.com/item?id=123"), "https://news.ycombinator.com/item?id=123")
  assert.strictEqual(Model.validateHttpUrl("javascript:alert(1)"), "")
  assert.strictEqual(Model.validateHttpUrl("file:///etc/passwd"), "")
  assert.strictEqual(Model.validateHttpUrl("data:text/html,<script>alert(1)</script>"), "")
  assert.strictEqual(Model.validateHttpUrl("https://example.com/$(id)"), "")
  assert.strictEqual(Model.validateHttpUrl("https://example.com/`id`"), "")
  assert.strictEqual(Model.validateHttpUrl('https://example.com/"quote"'), "")
  assert.strictEqual(Model.validateHttpUrl("https://example.com/path with spaces"), "")

  var fallbackStory = { id: "50399933", url: "javascript:alert(1)" }
  assert.strictEqual(Model.safeStoryUrl(fallbackStory), "https://news.ycombinator.com/item?id=50399933")
  assert.strictEqual(Model.safeCommentsUrl(fallbackStory), "https://news.ycombinator.com/item?id=50399933")
})()

// 4. Response size, collection size, identifier, and timestamp bounds
;(function testBoundsAndValidation() {
  var nowMs = 1794050000 * 1000
  var oversizedRaw = new Array(Model.MAX_RESPONSE_LENGTH + 10).join("x")
  assert.deepStrictEqual(Model.parseAlgoliaResponse(oversizedRaw, 10, nowMs), [])

  var rawPayload = JSON.stringify({
    hits: [
      {
        objectID: "50399933",
        title: 'Libghostty 1.0 <img src="https://example.invalid/tracker">',
        url: "https://mitchellh.com/writing/libghostty-1-0",
        points: 999999999,
        num_comments: -5,
        author: "<b>mfiguiere</b>",
        created_at_i: 1794007852
      },
      {
        objectID: "not-an-id",
        title: "Invalid ID story",
        url: "https://example.com"
      },
      {
        objectID: "50399933",
        title: "Duplicate ID story",
        url: "https://example.com"
      }
    ]
  })

  var stories = Model.parseAlgoliaResponse(rawPayload, 10, nowMs)
  assert.strictEqual(stories.length, 1, "invalid and duplicate IDs must be rejected")
  assert.strictEqual(stories[0].id, 50399933)
  assert.strictEqual(stories[0].title, "Libghostty 1.0")
  assert.strictEqual(stories[0].author, "mfiguiere")
  assert.strictEqual(stories[0].points, 1000000, "points must be clamped")
  assert.strictEqual(stories[0].comments, 0, "negative comments must clamp to 0")
  assert.strictEqual(stories[0].domain, "mitchellh.com")
})()

// 5. QML static check: ensure PlainText.qml sets Text.PlainText and Panel.qml has no raw Text{}
;(function testQmlPlainTextSinkSafety() {
  var plainQml = fs.readFileSync(path.join(__dirname, "PlainText.qml"), "utf8")
  assert.ok(plainQml.indexOf("textFormat: Text.PlainText") !== -1, "PlainText.qml must enforce Text.PlainText")

  var panelQml = fs.readFileSync(path.join(__dirname, "Panel.qml"), "utf8")
  assert.strictEqual(/\bText\s*\{/.test(panelQml), false, "Panel.qml must use PlainText instead of bare Text {}")
})()

console.log("All Model.test.js regression checks passed.")
