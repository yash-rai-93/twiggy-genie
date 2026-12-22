# Frontend design tooling

Verified in Codex Cloud on 22 December 2026. React 19.3.1, Vite, npm 11.21.3, Node 24.24.0 and Codex CLI 0.172.0-alpha.2. Workspace tooling stays outside the product build. Only Motion and its transitive modules were added to npm. The local Fraunces Latin weight file and OFL came from the Fontsource variable package 5.3.2.

| Tool | Verification and use | Access and limits |
|---|---|---|
| Hallmark v2, Nutlope/hallmark 04977e1 | Installed with skills 1.12.2 from reviewed official checkout. Audit and full redesign with rendered before and after lint, composition and hero review. | Local, no login. See the outstanding handler comparison in FRONTEND_REPORT.md. |
| Unslop, heydamir/unslop 7b01aa9 | Copied the official skills/unslop directory to the local design workspace. Applied the signs, spacing, color, type, copy, controls, visual and motion checks. Credit to Damir Sokolovsky, CC BY 4.0. | Local, no dedicated installer available. No external code copied into the site. |
| Hairline, lucasmarkes/hairline 034f4bf | Both skills installed. Adopted the bowl and star from the app mark as a stack of tiffin tiers. Built, validated and inspected a standalone figure and adapted it to typed SVG in Guide.tsx. | MIT, local. The look runner needed the system Chromium executable and a loopback page instead of file navigation. Kernel and bench unchanged. See benchmark source and license. |
| Astryx 0.1.0 plugin, meta/astryx c6013972 | Added local marketplace from official clone and installed with Codex CLI. React 19 compatible. Beta includes over 150 components, typed theming and prebuilt CSS. | No login needed for local plugin install. No runtime migration. StyleX conventions, a second component vocabulary and beta API churn outweigh benefits for the existing native dialogs and forms. |
| 21st.dev CLI 1.19.12 | Official init returned remote server configuration. Added the unified entry using API_KEY_21ST by name. | Credential absent. No discovery, imports or paid usage. Legacy Magic skipped. |
| Figma | Official account connector authenticated. Created six paint styles, three handoff text styles, a button, editable desktop hero study and eight compressed browser references. | Figma’s account connector works in this chat. Separate CLI remote entry is enabled with unknown OAuth state. The file is in drafts. The references are raster, and the study uses Fraunces Bold because ExtraBold was unavailable. |
| Playwright MCP 0.0.88 | Configured and verified initialize and tool listing via stdio. Used the repository runner 1.66.1 and installed Chromium 156 for all screenshots and checks. | No login. Optional local axe-core 4.14.1 scanned 20 states. |
| Motion 15.0.3 | Installed using npm. React 19 peer range supported. LazyMotion with domAnimation, reduced-motion config, interaction tests. | MIT. No GSAP, no second animation library. |
| Context7 MCP 4.9.17 | Configured stdio, verified initialize, tool listing, Motion lookup and LazyMotion documentation query. | Anonymous query succeeded. No repository or prompt data sent. |
| shadcn/ui | Not present. No server installed. | Conditional request does not apply. |

## Reproduction

From a separate tooling directory, review official sources at the listed revisions before installing. Keep requested skills in that directory’s .agents/skills and run codex there to discover them. The installed skills are local to this Cloud workspace and the CLI config is separate from chat tools. New interactive CLI sessions discover changed plugins and MCP entries. No restart is needed for npm or the running site. For another Cloud environment repeat setup there. Account connections are separate. Check existing entries before adding. Keep all credentials outside the repository.

```sh
npx skills@1.12.2 add nutlope/hallmark --agent codex
npx skills@1.12.2 add lucasmarkes/hairline --agent codex
git clone https://github.com/heydamir/unslop.git
cp -r unslop/skills/unslop .agents/skills/
codex plugin marketplace add meta/astryx
codex plugin add astryx@astryx
codex mcp add playwright -- npx @playwright/mcp@0.0.88
codex mcp add context7 -- npx -y @upstash/context7-mcp@4.9.17
codex mcp add figma --url https://mcp.figma.com/mcp
npx @21st-dev/cli@1.19.12 init --client codex
codex mcp list
```

For CLI Figma OAuth, run codex mcp login figma in the intended CLI session. For 21st, configure the named secret privately before restarting the CLI. No live 21st feature depends on this.
