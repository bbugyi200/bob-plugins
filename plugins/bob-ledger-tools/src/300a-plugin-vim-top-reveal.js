// Vim `gg` reveals the note header (bob-cli-gg top_only). Stock Obsidian Vim
// ends every motion with a `"nearest"` scroll, so `gg` stops as soon as line 1
// is visible and leaves the title-slot header above the viewport. This fragment
// adds a `gg`-shaped motion that lands exactly like stock and then runs Vim
// `zb` (cursor line to the bottom edge, header included) via the editor's own
// `scrollDOM`. `G` and every other motion are untouched.
const BOB_LEDGER_VIM_TOP_REVEAL_MOTION = "bobLedgerMoveToTopAndReveal";
const BOB_LEDGER_VIM_TOP_REVEAL_MEASURE_KEY = "bob-ledger-vim-top-reveal";
const BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS = {
  forward: false,
  explicitRepeat: true,
  linewise: true,
  toJumplist: true,
};

// One pending reveal per CM6 view. A second `gg` in the same frame coalesces
// onto the first deferred measure instead of queueing another scroll.
const vimTopRevealPendingViews = typeof WeakSet === "function" ? new WeakSet() : null;
const vimTopRevealPendingList = [];

function vimTopRevealFindFirstNonWhiteSpaceCharacter(line) {
  try {
    if (line === null || line === undefined) return 0;
    const text = String(line);
    if (text.length === 0) return 0;
    const found = text.search(/\S/);
    return found === -1 ? text.length : found;
  } catch (_) {
    return 0;
  }
}

// Mirror of stock `moveToLineOrEdgeOfDocument` for `forward: false`:
// `lineNum = firstLine; if (repeatIsExplicit) lineNum = repeat -
// firstLineNumber; return Pos(lineNum, firstNonWhiteSpace(line))`.
function vimTopRevealTargetPos(cm, motionArgs, Pos) {
  const fallbackPos = (line, ch) => {
    try {
      if (typeof Pos === "function") return new Pos(line, ch);
    } catch (_) {}
    return { line, ch };
  };
  try {
    if (!cm || typeof cm.firstLine !== "function") {
      return fallbackPos(0, 0);
    }
    let lineNum = cm.firstLine();
    try {
      if (motionArgs && motionArgs.repeatIsExplicit) {
        const firstLineNumber = typeof cm.getOption === "function"
          ? cm.getOption("firstLineNumber")
          : 0;
        const base = Number.isFinite(Number(firstLineNumber)) ? Number(firstLineNumber) : 0;
        const repeat = Number(motionArgs.repeat);
        if (Number.isFinite(repeat)) {
          lineNum = Math.floor(repeat) - base;
        }
      }
    } catch (_) {}
    let lineText;
    try {
      lineText = typeof cm.getLine === "function" ? cm.getLine(lineNum) : undefined;
    } catch (_) {
      lineText = undefined;
    }
    return fallbackPos(lineNum, vimTopRevealFindFirstNonWhiteSpaceCharacter(lineText));
  } catch (_) {
    return fallbackPos(0, 0);
  }
}

// Under `counted_gg = top_only` the trigger is bare `gg` or `1gg`, both of
// which land on the first line. A counted `Ngg` that lands lower keeps
// today's scroll.
function vimTopRevealIsTopTarget(cm, target) {
  try {
    if (!cm || typeof cm.firstLine !== "function") return false;
    if (!target || !Number.isFinite(Number(target.line))) return false;
    return Number(target.line) === Number(cm.firstLine());
  } catch (_) {
    return false;
  }
}

// Pure zb target: park the cursor line at the bottom edge so the header above
// it is visible. When header plus line fit, this is 0.
function vimTopRevealScrollTop(measure) {
  try {
    const lineBottom = Number(measure && measure.lineBottom);
    const clientHeight = Number(measure && measure.clientHeight);
    if (!Number.isFinite(lineBottom) || !Number.isFinite(clientHeight) || clientHeight < 0) {
      return 0;
    }
    return Math.max(0, lineBottom - clientHeight);
  } catch (_) {
    return 0;
  }
}

function vimTopRevealPendingHas(view) {
  try {
    if (vimTopRevealPendingViews && view) return vimTopRevealPendingViews.has(view);
  } catch (_) {}
  try {
    return vimTopRevealPendingList.indexOf(view) !== -1;
  } catch (_) {
    return false;
  }
}

function vimTopRevealPendingAdd(view) {
  try {
    if (vimTopRevealPendingViews && view) {
      vimTopRevealPendingViews.add(view);
      return;
    }
  } catch (_) {}
  try {
    if (vimTopRevealPendingList.indexOf(view) === -1) vimTopRevealPendingList.push(view);
  } catch (_) {}
}

function vimTopRevealPendingDelete(view) {
  try {
    if (vimTopRevealPendingViews && view) {
      vimTopRevealPendingViews.delete(view);
      return;
    }
  } catch (_) {}
  try {
    const at = vimTopRevealPendingList.indexOf(view);
    if (at !== -1) vimTopRevealPendingList.splice(at, 1);
  } catch (_) {}
}

function vimTopRevealDefer(callback) {
  try {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(callback);
      return;
    }
  } catch (_) {}
  try {
    const raf = typeof window !== "undefined" && window && window.requestAnimationFrame;
    if (typeof raf === "function") {
      raf.call(window, callback);
      return;
    }
  } catch (_) {}
  setTimeout(callback, 0);
}

function vimTopRevealViewDisconnected(view) {
  try {
    const dom = view && (view.dom || view.contentDOM);
    if (dom && typeof dom.isConnected === "boolean") return !dom.isConnected;
  } catch (_) {}
  return false;
}

// Coalesced zb: defer one frame past Vim's own end-of-operation scroll (and
// past any card-guard clamp), then measure the landed line and write only the
// editor's own scrollDOM. Never throws, never touches workspace scroll.
function vimTopRevealRequest(view) {
  try {
    if (!view) return false;
    if (vimTopRevealViewDisconnected(view)) return false;
    if (typeof view.requestMeasure !== "function") return false;
    if (vimTopRevealPendingHas(view)) return true;
    vimTopRevealPendingAdd(view);
    vimTopRevealDefer(() => {
      try {
        if (vimTopRevealViewDisconnected(view)) return;
        view.requestMeasure({
          key: BOB_LEDGER_VIM_TOP_REVEAL_MEASURE_KEY,
          read(measuredView) {
            try {
              const target = measuredView || view;
              if (!target || vimTopRevealViewDisconnected(target)) return null;
              const state = target.state;
              const head = state && state.selection && state.selection.main
                ? state.selection.main.head
                : null;
              if (!Number.isInteger(head)) return null;
              if (typeof target.lineBlockAt !== "function") return null;
              let block = null;
              try {
                block = target.lineBlockAt(head);
              } catch (_) {
                return null;
              }
              if (!block || !Number.isFinite(Number(block.bottom))) return null;
              const scrollDOM = target.scrollDOM;
              if (!scrollDOM || typeof scrollDOM.getBoundingClientRect !== "function") return null;
              if (typeof target.documentTop !== "number" || !Number.isFinite(target.documentTop)) return null;
              let rect = null;
              try {
                rect = scrollDOM.getBoundingClientRect();
              } catch (_) {
                return null;
              }
              if (!rect || !Number.isFinite(Number(rect.top))) return null;
              const scrollTop = Number(scrollDOM.scrollTop);
              if (!Number.isFinite(scrollTop)) return null;
              const lineBottom = Number(block.bottom) + Number(target.documentTop)
                - Number(rect.top) + scrollTop;
              const clientHeight = Number(scrollDOM.clientHeight);
              if (!Number.isFinite(lineBottom) || !Number.isFinite(clientHeight)) return null;
              return { lineBottom, clientHeight };
            } catch (_) {
              return null;
            } finally {
              // Allow the next `gg` to schedule a fresh reveal once this
              // frame's measure has been queued; the write below still runs.
              try {
                vimTopRevealPendingDelete(view);
              } catch (_) {}
            }
          },
          write(measured, measuredView) {
            try {
              if (!measured) return;
              const target = measuredView || view;
              if (!target || vimTopRevealViewDisconnected(target)) return;
              const scrollDOM = target.scrollDOM;
              if (!scrollDOM) return;
              scrollDOM.scrollTop = vimTopRevealScrollTop(measured);
            } catch (_) {}
          },
        });
      } catch (_) {
        try {
          vimTopRevealPendingDelete(view);
        } catch (_) {}
      }
    });
    return true;
  } catch (_) {
    return false;
  }
}

function vimTopRevealMotionHandler(cm, head, motionArgs) {
  try {
    let Pos = null;
    try {
      Pos = typeof window !== "undefined" && window.CodeMirrorAdapter
        ? window.CodeMirrorAdapter.Pos
        : null;
    } catch (_) {
      Pos = null;
    }
    const target = vimTopRevealTargetPos(cm, motionArgs, Pos || function (line, ch) {
      this.line = line;
      this.ch = ch;
    });
    try {
      if (vimTopRevealIsTopTarget(cm, target)) {
        const cm6 = cm && (cm.cm6 || cm.cm || cm);
        vimTopRevealRequest(cm6);
      }
    } catch (_) {}
    return target;
  } catch (_) {
    try {
      return head;
    } catch (_) {
      return null;
    }
  }
}

class BobLedgerToolsVimTopRevealMixin {
  registerVimTopRevealMappings() {
    try {
      const vim = typeof window === "undefined" ? null : window.CodeMirrorAdapter && window.CodeMirrorAdapter.Vim;
      if (!vim) return false;
      if (typeof vim.defineMotion !== "function" || typeof vim.mapCommand !== "function") return false;
      try {
        vim.defineMotion(BOB_LEDGER_VIM_TOP_REVEAL_MOTION, vimTopRevealMotionHandler);
      } catch (_) {
        return false;
      }
      const stockArgs = {
        forward: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.forward,
        explicitRepeat: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.explicitRepeat,
        linewise: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.linewise,
        toJumplist: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.toJumplist,
      };
      const visualArgs = {
        forward: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.forward,
        explicitRepeat: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.explicitRepeat,
        linewise: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.linewise,
        toJumplist: BOB_LEDGER_VIM_TOP_REVEAL_STOCK_ARGS.toJumplist,
      };
      try {
        vim.mapCommand("gg", "motion", BOB_LEDGER_VIM_TOP_REVEAL_MOTION, stockArgs, { context: "normal" });
      } catch (_) {
        return false;
      }
      try {
        vim.mapCommand("gg", "motion", BOB_LEDGER_VIM_TOP_REVEAL_MOTION, visualArgs, { context: "visual" });
      } catch (_) {
        try {
          if (typeof vim.unmap === "function") vim.unmap("gg", "normal");
        } catch (_) {}
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  teardownVimTopReveal() {
    try {
      const vim = typeof window === "undefined" ? null : window.CodeMirrorAdapter && window.CodeMirrorAdapter.Vim;
      if (!vim || typeof vim.unmap !== "function") return false;
      try {
        vim.unmap("gg", "normal");
      } catch (_) {}
      try {
        vim.unmap("gg", "visual");
      } catch (_) {}
      return true;
    } catch (_) {
      return false;
    }
  }
}
