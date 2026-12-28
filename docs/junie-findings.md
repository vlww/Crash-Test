### Scout Side menu is not keyboard reachable

The Scout Side dropdown renders Defend and Attack as `role="option"` list items with click handlers, but neither the listbox nor its options can receive keyboard focus or handle keyboard selection. The menu can only be used with a pointer. This reproduces at every requested viewport:

- 1359×769: [screenshot](junie-findings/scout-menu-side-1359x769.png)
- 1440×760: [screenshot](junie-findings/scout-menu-side-1440x760.png)
- 1512×827: [screenshot](junie-findings/scout-menu-side-1512x827.png)
- 1920×970: [screenshot](junie-findings/scout-menu-side-1920x970.png)
- 2560×1300: [screenshot](junie-findings/scout-menu-side-2560x1300.png)

The UI test intentionally fails on this existing app defect; no app files were changed.