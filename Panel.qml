import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

Panel {
  id: root
  moduleName: "phil.hackernews"
  ipcTarget: "phil.hackernews"
  manageIpc: false

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  readonly property Item panelFlick: panel.loadedContent ? panel.loadedContent.panelFlick : null
  readonly property Item storyColumn: panel.loadedContent ? panel.loadedContent.storyColumn : null

  property var stories: []
  property bool loading: false
  property bool fetchFailed: false
  property double lastUpdatedMs: 0
  property int retryCount: 0

  property string focusSection: "stories"
  property int storyIndex: 0
  property bool cursorActive: false

  // Local optimistic state for autoRefresh so toggling responds immediately
  // and persists to shell.json when hosted in the bar.
  property var autoRefreshOverride: null
  readonly property bool autoRefresh: autoRefreshOverride !== null
    ? autoRefreshOverride === true
    : setting("autoRefresh", true) !== false
  readonly property int refreshMinutes: Model.clampRefreshMinutes(setting("refreshMinutes", Model.DEFAULT_REFRESH_MINUTES))
  readonly property int storyCount: Model.clampStoryCount(setting("storyCount", Model.DEFAULT_STORIES))

  readonly property color foreground: bar ? bar.foreground : Commons.Color.foreground
  readonly property color urgent: bar ? bar.urgent : Commons.Color.urgent
  readonly property color dim: Qt.darker(foreground, 1.55)
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property bool headerHasCursor: cursorActive && focusSection === "header"

  readonly property string heroMetaText: autoRefresh
    ? Model.neutralizeMarkup(
        strings.tn("panel.autoRefreshOn", refreshMinutes).arg(Commons.I18n.formatNumber(refreshMinutes)),
        120
      )
    : Model.neutralizeMarkup(strings.t("panel.autoRefreshOff"), 120)

  readonly property string heroDetailText: stories.length > 0
    ? Model.neutralizeMarkup(
        strings.tn("panel.storyCount", stories.length).arg(Commons.I18n.formatNumber(stories.length)),
        48
      )
    : ""

  readonly property string toggleAutoRefreshHint: Model.neutralizeMarkup(
    autoRefresh ? strings.t("panel.disableAutoRefresh") : strings.t("panel.enableAutoRefresh"),
    120
  )

  readonly property string updatedTimeText: {
    if (lastUpdatedMs <= 0) return ""
    var locale = Qt.locale(Commons.I18n.formatLocale)
    var formatted = locale.toString(new Date(lastUpdatedMs), Locale.NarrowFormat)
    return Model.neutralizeMarkup(strings.t("panel.updatedAt").arg(formatted), 80)
  }

  onSettingsChanged: {
    if (settings && settings.autoRefresh !== undefined && autoRefreshOverride !== null) {
      if ((settings.autoRefresh !== false) === autoRefreshOverride) {
        autoRefreshOverride = null
      }
    }
  }

  onStoryCountChanged: Qt.callLater(refresh)

  function toggleAutoRefresh() {
    var next = !root.autoRefresh
    root.autoRefreshOverride = next
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function") {
      var entry = { id: root.moduleName }
      if (root.settings && typeof root.settings === "object") {
        for (var key in root.settings) {
          if (key !== "id") entry[key] = root.settings[key]
        }
      }
      entry.autoRefresh = next
      root.bar.shell.updateEntryInline(root.moduleName, entry)
    }
    if (next && stories.length === 0) root.refresh()
  }

  function refresh() {
    retryCount = 0
    retryTimer.stop()
    startFetch()
  }

  function startFetch() {
    if (fetchProc.running) return
    loading = true
    fetchProc.command = [
      "curl",
      "-fsS",
      "--proto", "=https",
      "--tlsv1.2",
      "--max-time", "8",
      "--max-filesize", String(Model.MAX_RESPONSE_LENGTH),
      Model.algoliaFrontPageUrl(root.storyCount)
    ]
    fetchProc.running = true
  }

  function scheduleRetry() {
    if (retryCount >= 2) {
      loading = false
      fetchFailed = stories.length === 0
      return
    }
    retryCount++
    retryTimer.restart()
  }

  function openUrlSafely(rawUrl) {
    var valid = Model.validateHttpUrl(rawUrl)
    if (valid === "") return
    Util.execArgv(["xdg-open", valid])
  }

  function openStory(story) {
    if (!story) return
    openUrlSafely(Model.safeStoryUrl(story))
    root.close()
  }

  function openComments(story) {
    if (!story) return
    openUrlSafely(Model.safeCommentsUrl(story))
    root.close()
  }

  function openFrontPage() {
    openUrlSafely(Model.HN_FRONT_PAGE_URL)
    root.close()
  }

  function selectedStory() {
    if (stories.length === 0) return null
    return stories[Math.max(0, Math.min(storyIndex, stories.length - 1))]
  }

  function ensureCursor() {
    if (stories.length === 0) {
      focusSection = "header"
      storyIndex = 0
      return
    }
    if (focusSection !== "stories" && focusSection !== "header") {
      focusSection = "stories"
    }
    if (storyIndex >= stories.length) storyIndex = Math.max(0, stories.length - 1)
    if (storyIndex < 0) storyIndex = 0
  }

  function setHeaderCursor() {
    cursorActive = true
    focusSection = "header"
    if (panelFlick) panelFlick.contentY = 0
  }

  function setStoryCursor(index) {
    cursorActive = true
    focusSection = "stories"
    storyIndex = index
    scrollCursorIntoView()
  }

  function moveCursor(dx, dy) {
    cursorActive = true
    ensureCursor()
    if (dy === 0) return
    if (focusSection === "header") {
      if (dy > 0 && stories.length > 0) {
        focusSection = "stories"
        storyIndex = 0
        scrollCursorIntoView()
      }
      return
    }
    if (focusSection === "stories") {
      if (dy < 0 && storyIndex === 0) {
        setHeaderCursor()
        return
      }
      storyIndex = Math.max(0, Math.min(stories.length - 1, storyIndex + dy))
      scrollCursorIntoView()
    }
  }

  function activateCursor() {
    ensureCursor()
    if (focusSection === "header") {
      toggleAutoRefresh()
    } else if (focusSection === "stories") {
      openStory(selectedStory())
    }
  }

  function scrollItemIntoView(item) {
    if (!panelFlick || !item) return
    Qt.callLater(function() {
      if (!item || !panelFlick) return
      var margin = Style.space(6)
      var point = item.mapToItem(panelFlick.contentItem, 0, 0)
      var top = point.y
      var bottom = top + item.height
      var viewTop = panelFlick.contentY
      var viewBottom = viewTop + panelFlick.height
      var maxY = Math.max(0, panelFlick.contentHeight - panelFlick.height)
      if (top < viewTop + margin) panelFlick.contentY = Math.max(0, top - margin)
      else if (bottom > viewBottom - margin) panelFlick.contentY = Math.min(maxY, bottom + margin - panelFlick.height)
    })
  }

  function scrollCursorIntoView() {
    if (focusSection === "stories" && storyColumn && storyIndex >= 0 && storyIndex < storyColumn.children.length) {
      scrollItemIntoView(storyColumn.children[storyIndex])
    }
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onOpenedChanged: if (opened) {
    cursorActive = false
    if (panelFlick) panelFlick.contentY = 0
    if (stories.length === 0 || (Date.now() - lastUpdatedMs > 60 * 1000)) {
      root.refresh()
    }
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }

  onStoryIndexChanged: scrollCursorIntoView()
  onStoriesChanged: ensureCursor()

  Process {
    id: fetchProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var raw = String(text || "").trim()
        if (!raw) {
          root.scheduleRetry()
          return
        }
        var parsed = Model.parseAlgoliaResponse(raw, root.storyCount, Date.now())
        if (parsed.length === 0) {
          root.scheduleRetry()
          return
        }
        root.stories = parsed
        root.lastUpdatedMs = Date.now()
        root.loading = false
        root.fetchFailed = false
        root.retryCount = 0
      }
    }
    onExited: function(exitCode) {
      if (exitCode !== 0 && root.loading) {
        root.scheduleRetry()
      }
    }
  }

  Timer {
    id: retryTimer
    interval: 2500
    repeat: false
    onTriggered: root.startFetch()
  }

  Timer {
    id: refreshTimer
    interval: root.refreshMinutes * 60 * 1000
    running: root.autoRefresh
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  Component.onCompleted: {
    if (!root.autoRefresh && root.stories.length === 0) {
      root.refresh()
    }
  }

  ShellIpc {
    target: root.ipcTarget
    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function refresh(): string { root.refresh(); return "ok" }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    slotSize: Style.bar.statusSlot
    text: ""
    tooltipText: root.opened
      ? ""
      : Model.barTooltipText(root.stories, function(k, fb) { return strings.t(k, fb) })

    onPressed: function(buttonCode) {
      if (buttonCode === Qt.RightButton || buttonCode === Qt.MiddleButton) root.refresh()
      else root.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    centerOnBar: false
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(440))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight, Style.space(580))

    content: PanelKeyCatcher {
      id: keyCatcher
      property alias panelFlick: panelFlick
      property alias storyColumn: storyColumn
      implicitHeight: column.implicitHeight
      anchors.fill: parent

      onMoveRequested: function(dx, dy) {
        if (!root.cursorActive) { root.cursorActive = true; return }
        root.moveCursor(dx, dy)
      }
      onActivateRequested: if (root.cursorActive) root.activateCursor()
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(t) {
        if (t === "r" || t === "R") root.refresh()
        else if (t === "a" || t === "A") root.toggleAutoRefresh()
        else if (t === "c" || t === "C") {
          var s = root.selectedStory()
          if (s) root.openComments(s)
        } else if (t === "o" || t === "O") {
          root.openFrontPage()
        }
      }

      Flickable {
        id: panelFlick
        anchors.fill: parent
        contentWidth: width
        contentHeight: column.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        flickableDirection: Flickable.VerticalFlick
        interactive: contentHeight > height
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        Column {
          id: column
          width: panelFlick.width
          spacing: Style.space(12)

          Item {
            id: header
            width: parent.width
            implicitHeight: hero.implicitHeight
            readonly property bool ringVisible: root.headerHasCursor
            function focusHero() { root.setHeaderCursor() }

            PanelHero {
              id: hero
              width: parent.width
              title: Model.neutralizeMarkup(strings.t("panel.title"), 60)
              detail: root.heroDetailText
              meta: root.heroMetaText
              foreground: root.foreground
              fontFamily: root.fontFamily
              iconOpacity: root.loading ? 0.65 : 1.0

              iconComponent: Component {
                Rectangle {
                  width: Style.space(34)
                  height: Style.space(34)
                  radius: Math.min(Style.space(6), Style.cornerRadius)
                  color: Style.selectedFillFor(root.foreground, Commons.Color.accent)
                  border.width: 1
                  border.color: Util.alpha(root.foreground, 0.25)

                  PlainText {
                    anchors.centerIn: parent
                    text: "Y"
                    color: root.foreground
                    font.family: root.fontFamily
                    font.pixelSize: Style.font.heading
                    font.bold: true
                  }
                }
              }

              trailingControl: Component {
                ToggleSwitch {
                  id: autoRefreshSwitch
                  checked: root.autoRefresh
                  busy: false
                  hasCursor: header.ringVisible
                  foreground: hero.foreground
                  onHovered: function(on) { if (on) header.focusHero() }
                  onToggled: root.toggleAutoRefresh()

                  PanelToolTip {
                    visible: autoRefreshSwitch.containsMouse
                    text: root.toggleAutoRefreshHint
                    fontFamily: hero.fontFamily
                  }
                }
              }
            }
          }

          PanelSeparator {
            foreground: root.foreground
          }

          Column {
            width: parent.width
            spacing: Style.space(8)

            RowLayout {
              width: parent.width
              spacing: Style.space(8)

              PanelSectionHeader {
                Layout.fillWidth: true
                text: Model.neutralizeMarkup(strings.t("panel.topStories"), 80)
                foreground: root.foreground
                fontFamily: root.fontFamily
              }

              PlainText {
                visible: root.updatedTimeText !== ""
                text: root.updatedTimeText
                color: root.dim
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
                Layout.alignment: Qt.AlignVCenter
              }

              PanelActionButton {
                id: openHnButton
                iconText: "󰖟"
                foreground: root.foreground
                fontFamily: root.fontFamily
                tooltipText: Model.neutralizeMarkup(strings.t("panel.openFrontPage"), 100)
                Layout.alignment: Qt.AlignVCenter
                onClicked: root.openFrontPage()
              }

              PanelActionButton {
                id: refreshButton
                iconText: root.loading ? "󰦖" : "󰑐"
                foreground: root.foreground
                fontFamily: root.fontFamily
                enabled: !root.loading
                tooltipText: Model.neutralizeMarkup(strings.t("panel.refresh"), 100)
                Layout.alignment: Qt.AlignVCenter
                onClicked: root.refresh()
              }
            }

            PlainText {
              visible: root.stories.length === 0
              width: parent.width
              topPadding: Style.space(12)
              bottomPadding: Style.space(12)
              text: root.loading
                ? strings.t("panel.loading")
                : (root.fetchFailed ? strings.t("panel.error") : strings.t("panel.empty"))
              color: root.fetchFailed && !root.loading ? root.urgent : root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.body
              horizontalAlignment: Text.AlignHCenter
              wrapMode: Text.WordWrap
            }

            Column {
              id: storyColumn
              visible: root.stories.length > 0
              width: parent.width
              spacing: Style.space(6)

              Repeater {
                model: root.stories
                StoryRow {
                  required property var modelData
                  required property int index
                  width: storyColumn.width
                  story: modelData
                  rowIndex: index
                }
              }
            }
          }
        }
      }
    }
  }

  component StoryRow: CursorSurface {
    id: storyRow
    property var story: null
    property int rowIndex: 0

    readonly property string storyTitle: story ? Model.neutralizeMarkup(story.title, Model.MAX_TITLE_LENGTH) : ""
    readonly property int storyPoints: story ? Model.validateCount(story.points, 1000000) : 0
    readonly property int storyComments: story ? Model.validateCount(story.comments, 1000000) : 0
    readonly property string storyDomain: story ? Model.neutralizeMarkup(story.domain, Model.MAX_DOMAIN_LENGTH) : ""
    readonly property string storyAuthor: story ? Model.neutralizeMarkup(story.author, Model.MAX_AUTHOR_LENGTH) : ""
    readonly property string storyAge: story
      ? Model.relativeTime(
          story.createdAt,
          root.lastUpdatedMs > 0 ? root.lastUpdatedMs : Date.now(),
          function(k, fb) { return strings.t(k, fb) },
          function(k, c, fb) { return strings.tn(k, c, fb) },
          Commons.I18n.formatNumber
        )
      : ""

    readonly property string metaLine: {
      var parts = []
      parts.push(strings.tn("story.points", storyPoints).arg(Commons.I18n.formatNumber(storyPoints)))
      if (storyDomain !== "") parts.push(storyDomain)
      if (storyAuthor !== "") parts.push(strings.t("story.byAuthor").arg(storyAuthor))
      if (storyAge !== "") parts.push(storyAge)
      return Model.neutralizeMarkup(parts.join(" · "), 180)
    }

    hasCursor: root.cursorActive && root.focusSection === "stories" && root.storyIndex === rowIndex
    foreground: root.foreground
    implicitHeight: storyContent.implicitHeight + Style.spacing.rowPaddingX

    MouseArea {
      id: rowMouse
      anchors.fill: parent
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onEntered: root.setStoryCursor(storyRow.rowIndex)
      onClicked: root.openStory(storyRow.story)
    }

    RowLayout {
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      anchors.leftMargin: Style.space(10)
      anchors.rightMargin: Style.space(8)
      spacing: Style.space(10)

      PlainText {
        text: Commons.I18n.formatNumber(storyRow.rowIndex + 1)
        color: storyRow.hasCursor ? root.foreground : root.dim
        font.family: root.fontFamily
        font.pixelSize: Style.font.bodySmall
        font.bold: true
        horizontalAlignment: Text.AlignRight
        Layout.preferredWidth: Style.space(18)
        Layout.alignment: Qt.AlignVCenter
      }

      ColumnLayout {
        id: storyContent
        Layout.fillWidth: true
        spacing: Style.space(2)

        PlainText {
          Layout.fillWidth: true
          text: storyRow.storyTitle
          color: root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.body
          elide: Text.ElideRight
        }

        PlainText {
          Layout.fillWidth: true
          text: storyRow.metaLine
          color: root.dim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          elide: Text.ElideRight
        }
      }

      PanelActionButton {
        id: commentsButton
        iconText: "󰆉"
        foreground: root.foreground
        fontFamily: root.fontFamily
        tooltipText: Model.commentsTooltipText(
          storyRow.story,
          function(k, c, fb) { return strings.tn(k, c, fb) },
          Commons.I18n.formatNumber
        )
        Layout.alignment: Qt.AlignVCenter
        onClicked: root.openComments(storyRow.story)
      }
    }
  }
}
