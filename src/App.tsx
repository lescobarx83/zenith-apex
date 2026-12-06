import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { IslandHeader } from "./components/IslandHeader";
import { MarkdownViewport } from "./components/MarkdownViewport";
import { MemoryDrawer } from "./components/MemoryDrawer";
import { PromptBar } from "./components/PromptBar";
import { useApexAssistant } from "./hooks/useApexAssistant";
import { useThemeSync } from "./hooks/useThemeSync";
import { openSettingsWindow, setIslandMode } from "./services/ipc";

type IslandPhase = "collapsed" | "expanding" | "expanded" | "collapsing";

const COLLAPSE_ANIMATION_MS = 195;

export function App() {
  const [phase, setPhase] = useState<IslandPhase>("collapsed");
  const [hovered, setHovered] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);

  const collapseTimerRef = useRef<number | null>(null);
  const rafOneRef = useRef<number | null>(null);
  const rafTwoRef = useRef<number | null>(null);
  const transitioningRef = useRef<boolean>(false);

  const {
    messages,
    rollingSummary,
    memoryFacts,
    inferenceState,
    error,
    selectedModel,
    availableModels,
    hasApiKey,
    clipboardBin,
    islandStyle,
    themeMode,
    accentColor,
    fontFamily,
    fontSize,
    mascotStyle,
    glassOpacity,
    showAura,
    collapseOnBlur,
    includeClipboard,
    clipboardPreview,
    useWebSearch,
    screenAttachment,
    isCapturingScreen,
    setSelectedModel,
    toggleClipboard,
    toggleWebSearch,
    captureScreen,
    clearScreenAttachment,
    sendPrompt,
    clearConversation,
    dismissError,
    addMemoryFact,
    removeMemoryFact,
    approveProposedCommand,
    rejectProposedCommand,
  } = useApexAssistant();

  useThemeSync({
    themeMode,
    accentColor,
    fontFamily,
    fontSize,
    glassOpacity,
    showAura,
  });

  useEffect(() => {
    document.documentElement.classList.toggle(
      "island-style-notch",
      islandStyle === "notch",
    );
  }, [islandStyle]);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
      if (rafOneRef.current !== null) {
        window.cancelAnimationFrame(rafOneRef.current);
      }
      if (rafTwoRef.current !== null) {
        window.cancelAnimationFrame(rafTwoRef.current);
      }
    };
  }, []);

  const handleExpand = useCallback(async () => {
    if (phase !== "collapsed" || transitioningRef.current) {
      return;
    }

    transitioningRef.current = true;
    setHovered(false);

    try {
      await setIslandMode(true);
    } catch {
      // Proceed even if resize emits a transient warning.
    }

    setPhase("expanding");
    rafOneRef.current = window.requestAnimationFrame(() => {
      rafTwoRef.current = window.requestAnimationFrame(() => {
        setPhase("expanded");
        transitioningRef.current = false;
      });
    });
  }, [phase]);

  const handleCollapse = useCallback(() => {
    if (phase !== "expanded" || transitioningRef.current) {
      return;
    }

    transitioningRef.current = true;
    setHovered(false);
    setMemoryOpen(false);
    setPhase("collapsing");

    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
    }

    collapseTimerRef.current = window.setTimeout(() => {
      setPhase("collapsed");
      void setIslandMode(false).finally(() => {
        transitioningRef.current = false;
      });
    }, COLLAPSE_ANIMATION_MS);
  }, [phase]);

  useEffect(() => {
    if (phase !== "expanded") {
      return;
    }

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (memoryOpen) {
          setMemoryOpen(false);
        } else {
          handleCollapse();
        }
      }
    };

    const maybeCollapseOnBlur = () => {
      if (!collapseOnBlur || isCapturingScreen) {
        return;
      }
      if (document.activeElement?.tagName === "SELECT") {
        return;
      }
      handleCollapse();
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("blur", maybeCollapseOnBlur);
    const unlistenBlur = listen("zenith://island-blur", maybeCollapseOnBlur);

    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("blur", maybeCollapseOnBlur);
      void unlistenBlur.then((unlisten) => unlisten());
    };
  }, [phase, memoryOpen, collapseOnBlur, isCapturingScreen, handleCollapse]);

  const handleSwitchToFastModel = useCallback(() => {
    setSelectedModel("gemini-3.8-flash");
    dismissError();
  }, [dismissError, setSelectedModel]);

  const handleQuickPrompt = useCallback(
    (prompt: string, useClipboard?: boolean, webSearch?: boolean) => {
      void sendPrompt(prompt, {
        includeClipboardOverride: useClipboard,
        useWebSearchOverride: webSearch,
      });
    },
    [sendPrompt],
  );

  const isExpandedHeader = phase !== "collapsed";
  const showBody = phase !== "collapsed";

  const shellClassName = [
    "island-shell",
    islandStyle === "notch" ? "island-shell--notch" : "island-shell--island",
    `island-shell--${phase}`,
    inferenceState === "thinking" ? "island-shell--thinking" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={shellClassName}
      onMouseEnter={() => {
        if (phase === "collapsed") {
          setHovered(true);
        }
      }}
      onMouseLeave={() => setHovered(false)}
    >
      <IslandHeader
        expanded={isExpandedHeader}
        hovered={hovered}
        inferenceState={inferenceState}
        mascotStyle={mascotStyle}
        selectedModel={selectedModel}
        availableModels={availableModels}
        hasMessages={messages.length > 0}
        memoryOpen={memoryOpen}
        memoryCount={memoryFacts.length}
        onExpand={() => void handleExpand()}
        onCollapse={handleCollapse}
        onClear={() => void clearConversation()}
        onSelectModel={setSelectedModel}
        onToggleMemory={() => setMemoryOpen((prev) => !prev)}
        onOpenSettings={() => void openSettingsWindow()}
      />

      {showBody && (
        <div
          className={`island-body ${phase === "collapsing" ? "island-body--closing" : ""}`}
        >
          {memoryOpen ? (
            <MemoryDrawer
              facts={memoryFacts}
              rollingSummary={rollingSummary}
              onAddFact={addMemoryFact}
              onDeleteFact={removeMemoryFact}
              onClose={() => setMemoryOpen(false)}
            />
          ) : (
            <MarkdownViewport
              messages={messages}
              inferenceState={inferenceState}
              mascotStyle={mascotStyle}
              error={error}
              hasApiKey={hasApiKey}
              clipboardBin={clipboardBin}
              onDismissError={dismissError}
              onSwitchToFastModel={handleSwitchToFastModel}
              onQuickPrompt={handleQuickPrompt}
              onApproveCommand={(msgId, cmd) =>
                void approveProposedCommand(msgId, cmd)
              }
              onRejectCommand={rejectProposedCommand}
            />
          )}

          <PromptBar
            expanded={phase === "expanded" && !memoryOpen}
            isThinking={inferenceState === "thinking"}
            includeClipboard={includeClipboard}
            clipboardPreview={clipboardPreview}
            clipboardBin={clipboardBin}
            useWebSearch={useWebSearch}
            screenAttachment={screenAttachment}
            isCapturingScreen={isCapturingScreen}
            onToggleClipboard={() => void toggleClipboard()}
            onToggleWebSearch={toggleWebSearch}
            onCaptureScreen={() => void captureScreen()}
            onClearScreenAttachment={clearScreenAttachment}
            onSubmit={sendPrompt}
            onCollapse={handleCollapse}
          />
        </div>
      )}
    </div>
  );
}

export default App;
