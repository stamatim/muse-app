import { useGpuix, type PublicInstance } from "@gpuix/react"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  clampIndex,
  filterCommands,
  groupCommands,
  interpretPaletteKey,
  revealScrollY,
  stepIndex,
  type PaletteCommand,
} from "../../command-palette.ts"
import { a11y } from "../../a11y.ts"
import { focusBorder } from "../../focus-style.ts"
import { capturePointer, hitBox } from "../../hit.ts"
import { GAP } from "../../layout.ts"
import { scrollYGrow } from "../../scroll.ts"
import { color, fill, measure, radius, stroke, type } from "../../theme.ts"
import { HStack, VStack } from "./stack.tsx"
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

  const { renderer } = useGpuix()
  const listRef = useRef<PublicInstance>(null)
  const activeRef = useRef<PublicInstance>(null)
  useEffect(() => {
    const host = renderer as {
      getElementBounds?: (id: number) => number[] | null
      getScrollOffset?: (id: number) => number[] | null
      scrollTo?: (id: number, x: number, y: number) => void
    }
    const list = listRef.current?.id
    const row = activeRef.current?.id
    if (list == null || row == null || !host.getElementBounds || !host.scrollTo) return
    const view = host.getElementBounds(list)
    const box = host.getElementBounds(row)
    if (!view || !box) return
    const currentY = host.getScrollOffset?.(list)?.[1] ?? 0
    const next = revealScrollY(currentY, { top: box[1]!, height: box[3]! }, { top: view[1]!, height: view[3]! })
    if (next != null) host.scrollTo(list, 0, next)
  }, [selected?.id, renderer])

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
        ...capturePointer,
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
          ...capturePointer,
          ...hitBox,
          position: "absolute",
          left: 0,
          top: 0,
          width: "100%",
          height: "100%",
        }}
      />
      <div
        {...a11y({ role: "dialog", "aria-label": "Command palette" })}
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
          maxHeight: measure.paletteMax,
          borderRadius: radius.xl,
          backgroundColor: fill.raised,
          borderWidth: stroke.hairline,
          borderColor: color.border,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <HStack
          gap="sm"
          style={{
            height: measure.control,
            minHeight: measure.control,
            paddingLeft: GAP.md,
            paddingRight: GAP.md,
            borderWidth: stroke.hairline,
            borderColor: color.border,
            flexShrink: 0,
          }}
        >
          <Icon name="search" color={color.mutedForeground} />
          <input
            {...a11y({ role: "searchbox", "aria-label": "Command search" })}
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
            theme={{ caret: color.ring }}
            style={{
              flexGrow: 1,
              minWidth: 0,
              fontSize: type.size.bodyLg,
              fontFamily: type.family,
              color: color.foreground,
            }}
          />
        </HStack>
        <VStack
          ref={listRef}
          gap="none"
          grow
          role="listbox"
          aria-label="Commands"
          style={{ ...scrollYGrow, paddingTop: GAP.xs, paddingBottom: GAP.xs }}
        >
          {visible.length === 0 ? (
            <VStack gap="none" align="center" style={{ paddingTop: GAP["2xl"], paddingBottom: GAP["2xl"] }}>
              <Txt tone="muted" size="body">
                No matching commands
              </Txt>
            </VStack>
          ) : (
            groups.map((group) => (
              <VStack key={group.group} gap="none" style={{ paddingTop: GAP.sm }}>
                <Txt
                  tone="muted"
                  size="micro"
                  weight="semibold"
                  style={{ paddingLeft: GAP.md, paddingRight: GAP.md, paddingBottom: GAP.xs }}
                >
                  {group.group}
                </Txt>
                {group.items.map((item) => {
                  const active = item.id === selected?.id
                  return (
                    <HStack
                      key={item.id}
                      ref={active ? activeRef : undefined}
                      role="option"
                      aria-label={item.title}
                      aria-selected={active}
                      testId={`palette-${item.id}`}
                      gap="sm"
                      onClick={() => run(item.id)}
                      style={{
                        ...hitBox,
                        height: measure.controlSm,
                        minHeight: measure.controlSm,
                        maxHeight: measure.controlSm,
                        paddingLeft: GAP.md,
                        paddingRight: GAP.md,
                        backgroundColor: active ? color.secondary : fill.raised,
                        cursor: "default",
                        borderRadius: radius.sm,
                        ...focusBorder(active, "transparent"),
                        hover: { backgroundColor: active ? color.secondary : fill.raisedHover },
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
                    </HStack>
                  )
                })}
              </VStack>
            ))
          )}
        </VStack>
      </div>
    </div>
  )
}
