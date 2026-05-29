import { describe, expect, test } from "bun:test"
import { readFileSync } from "fs"
import { join } from "path"

// Test that FileTabContent Tabs.Content has correct flex layout classes
describe("FileTabContent layout", () => {
  test("Tabs.Content should use flex flex-col, not mt-3", () => {
    const filePath = join(import.meta.dir, "file-tab-content.tsx")
    const content = readFileSync(filePath, "utf-8")

    // The Tabs.Content for file tabs should NOT have mt-3 (which causes top-left offset)
    // It should have flex flex-col to properly fill the container space
    const tabsContentMatch = content.match(/<Tabs\.Content\s+value=\{props\.tab\}[^>]*class="([^"]+)"/)

    expect(tabsContentMatch).toBeTruthy()
    if (!tabsContentMatch) return

    const className = tabsContentMatch[1]

    // Should NOT have mt-3 (margin-top causes top-left positioning issue)
    expect(className).not.toContain("mt-3")

    // Should have flex flex-col for proper flexbox layout
    expect(className).toContain("flex")
    expect(className).toContain("flex-col")

    // Should have h-full to fill available height
    expect(className).toContain("h-full")
  })

  test("other Tabs.Content in session-side-panel use consistent layout", () => {
    const filePath = join(import.meta.dir, "session-side-panel.tsx")
    const content = readFileSync(filePath, "utf-8")

    // Find all Tabs.Content and check they use consistent layout
    const tabsContentMatches = content.matchAll(/<Tabs\.Content\s+value="[^"]*"[^>]*class="([^"]+)"/g)

    for (const match of tabsContentMatches) {
      const className = match[1]
      // Review panel uses flex flex-col - consistent pattern
      if (match[0].includes('value="review"') || match[0].includes('value="context"')) {
        expect(className).toContain("flex")
        expect(className).toContain("flex-col")
        expect(className).toContain("h-full")
      }
    }
  })
})