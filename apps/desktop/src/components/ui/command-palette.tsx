import { useEffect, useMemo, useRef, useState } from "react"

import {
  clampIndex,
  filterCommands,
  groupCommands,
  interpretPaletteKey,
  stepIndex,
  type PaletteCommand,
} from "../../command-palette.ts"
import { color, measure, radius, space, stroke, type } from "../../theme.ts"
import { Icon } from "./icon.tsx"
import { Txt } from "./txt.tsx"

export function CommandPalette({
  commands,
  onRun,
  onClose,
  onTyping,
}: {
  commands: PaletteCommand[]
  onRun: (id: string) => void
  onClose: () => void
  onTyping?: (focused: boolean) => void
}) {
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const visible = useMemo(() => filterCommands(commands, query), [commands, query])
  const groups = useMemo(() => groupCommands(visible), [visible])
  const selected = visible[clampIndex(index, visible.length)] ?? null

  const onTypingRef = useRef(onTyping)
  onTypingRef.current = onTyping

  useEffect(() => {
    setIndex((current) => clampIndex(current, visible.length))
  }, [visible.length])

  useEffect(() => () => onTypingRef.current?.(false), [])

  const run = (id?: string) => {
    const next = id ?? selected?.id
    if (!next) return
    onRun(next)
    onClose()
  }

  return (
    <div
      testId="command-palette-layer"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        justifyContent: "center",
      }}
    >
      <div
        testId="command-palette-backdrop"
        onMouseDown={onClose}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: "100%",
        }}
      />
      <div
        testId="command-palette"
        onKeyDown={(event) => {
          const command = interpretPaletteKey(event.key ?? event.keyChar ?? "")
          if (!command) return
          if (command.type === "dismiss") onClose()
          else if (command.type === "run") run()
          else setIndex((current) => stepIndex(current, filterCommands(commands, query).length, command.delta))
        }}
        style={{
          width: measure.palette,
          marginTop: measure.paletteTop,
          maxHeight: 420,
          borderRadius: radius.lg,
          backgroundColor: color.raised,
          borderWidth: stroke.hairline,
          borderColor: color.borderStrong,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: measure.control,
            minHeight: measure.control,
            paddingLeft: space[3],
            paddingRight: space[3],
            borderWidth: stroke.hairline,
            borderColor: color.border,
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: space[2],
            flexShrink: 0,
          }}
        >
          <Icon name="search" color={color.tertiary} />
          <input
            testId="command-palette-input"
            value={query}
            placeholder="Jump to a room or run a command"
            autoFocus
            onChange={(event) => {
              setQuery(event.value ?? "")
              setIndex(0)
            }}
            onFocus={() => onTyping?.(true)}
            onBlur={() => onTyping?.(false)}
            theme={{ caret: color.accent }}
            style={{
              flexGrow: 1,
              minWidth: 0,
              fontSize: type.size.bodyLg,
              fontFamily: type.family,
              color: color.text,
            }}
          />
        </div>
        <div style={{ flexGrow: 1, minHeight: 0, overflow: "scroll", paddingTop: space[1], paddingBottom: space[1] }}>
          {visible.length === 0 ? (
            <div style={{ paddingTop: space[6], paddingBottom: space[6], alignItems: "center" }}>
              <Txt tone="tertiary" size="body">
                No matching commands
              </Txt>
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.group} style={{ paddingTop: space[2] }}>
                <Txt
                  tone="tertiary"
                  size="micro"
                  weight="semibold"
                  style={{ paddingLeft: space[3], paddingRight: space[3], paddingBottom: space[1] }}
                >
                  {group.group}
                </Txt>
                {group.items.map((item) => {
                  const active = item.id === selected?.id
                  return (
                    <div
                      key={item.id}
                      testId={`palette-${item.id}`}
                      onClick={() => run(item.id)}
                      style={{
                        height: measure.controlSm,
                        minHeight: measure.controlSm,
                        maxHeight: measure.controlSm,
                        paddingLeft: space[3],
                        paddingRight: space[3],
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: space[2],
                        backgroundColor: active ? color.overlayStrong : "transparent",
                        cursor: "default",
                        hover: { backgroundColor: active ? color.overlayStrong : color.overlay },
                      }}
                    >
                      <Txt size="body" style={{ flexGrow: 1, minWidth: 0 }} truncate>
                        {item.title}
                      </Txt>
                      {item.hint ? (
                        <Txt tone="muted" size="micro" mono>
                          {item.hint}
                        </Txt>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
