# GROS-INS-009 — Six-column email gallery

Status: review. Owner/task: codex/inspiration-six-column.

Owner requested six emails in a row and taller 600 by 1500 previews to make long email designs easier to scan.

Use six columns from the wide desktop breakpoint, with four, three, two and one as the screen narrows. Give every thumbnail a 2:5 aspect ratio and render original HTML in a fixed 600 by 1500 frame scaled proportionately to its card. Retain full email viewing, phone/desktop switching, navigation, search, filters and owner actions. This changes only gallery presentation, with no new dependency, data read, processing job or authorization change.

Verify existing Inspiration behavior, typecheck and lint, then inspect six items sharing a desktop row and the 2:5 preview geometry on the live page.

Validation: all 74 existing Inspiration tests pass, with typecheck and focused lint. This is a reversible layout change; live geometry and visual checks follow publication.
