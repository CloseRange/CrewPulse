# CrewPulse Design System

## Visual principles

Use an approachable, professional workforce-management interface: clear hierarchy, quiet surfaces, subtle borders, and restrained celebration. Use Inter Variable, Lucide icons, 12px card corners, 8px control corners, minimal shadows, and an 8px spacing rhythm. Interactive targets are at least 44px tall.

## Semantic theme tokens

| Token | Light | Dark |
| --- | --- | --- |
| Primary | `#6366F1` | `#818CF8` |
| Primary hover | `#4F46E5` | `#A5B4FC` |
| Sidebar | `#181C2E` | `#111522` |
| Sidebar secondary | `#282D43` | `#252B3D` |
| Page | `#F5F6FA` | `#0F111A` |
| Surface | `#FFFFFF` | `#1B2030` |
| Raised surface | `#F1F5F9` | `#252B3D` |
| Border | `#E2E8F0` | `#30384C` |
| Text | `#1E293B` | `#F1F5F9` |
| Muted text | `#64748B` | `#94A3B8` |
| Success | `#16A34A` | `#4ADE80` |
| Warning | `#D97706` | `#FBBF24` |
| Error | `#DC2626` | `#F87171` |
| Recognition | `#EAB308` | `#FACC15` |

Task category colors: training `#8B5CF6`, store-wide `#2563EB`, daily operations `#0D9488`, assigned `#EA580C`, cleaning `#16A34A`. Use CSS variables (`--task-*`) rather than component-specific hex values.

## Responsive behavior

- Under 768px: compact header, fixed five-item bottom navigation, vertically stacked cards, safe-area padding, and no desktop data table.
- 768–1023px: collapsed 72px sidebar.
- 1024px and up: persistent 240px sidebar and responsive content.
- 1440px and up: wider dashboard content.

Light and dark modes can be selected explicitly; system preference is the default. Theme selection is stored in local browser storage and does not affect authorization or server data.

## Shared interaction states

Use a visible state for loading, empty, error, disabled, confirmation, and success. Do not present placeholder modules or sample task data as connected functionality. The initial task preview carries a development-data notice.

Use `useConfirmation` from `src/components/confirmation-dialog.tsx` for in-app confirmations. Render its `confirmationDialog`, await `confirm`, and use the danger variant for destructive actions. The native browser warning is still required for unsaved changes when leaving or reloading a page.
