# Using Zenblade

### Lighting

1. Choose an effect category and firmware effect.
2. Adjust the controls exposed by that effect.
3. For effects that accept a base color, use the color picker, type a hex value such as `#7A00FF`, or pick a preset.
4. Select **Apply lighting** to write the settings to the keyboard.

Moving effects animate in the preview at a pace that follows **Speed**. The preview is still when macOS **Reduce motion** is on.

The app intentionally omits firmware mode `2` (`Alpha Mods`) because it is not supported by this keyboard. Stored or reported mode-2 values safely fall back to **Solid**; the remaining firmware IDs are not renumbered.

### Feel

- **Press** controls how far a key travels before registering, from 0.1 to 4.0 mm.
- **Release** controls how far it must return before unregistering.
- **Rapid Trigger** allows a key to retrigger as soon as its direction changes.
- **Continuous** keeps a key in Rapid Trigger until it is fully released, instead of resetting at the press point.
- **Snappy**, **Balanced**, and **Typing** provide starting points.
- **Apply feel** writes the settings to the current keyboard profile. It is available when something has changed since the last write.
- The **Typing test** shows words per minute, average key hold time, and **Double presses**: re-presses within 25 ms of a release, which usually means a key is bouncing at a very short press point.

### Keyboard

Select a key in the keyboard diagram to give it its own press and release points. Shift-click (or Command-click) adds keys to the selection, and **WASD**, **Arrows**, and **Modifiers** select common groups, so one change can tune several keys. Those keys can also have **Rapid Trigger** and **Continuous** forced on or off, for example Rapid Trigger on WASD but not on Escape.

**Save key** stores the change on the Mac while the keyboard is disconnected; **Apply key** also writes it to a connected keyboard. **Reset key** returns the selected keys to the profile's Feel values. Keys with their own feel show their press point in the corner; hover for the full setting. **Reset all keys** appears once a key has its own feel, and does the same for every key in the profile after a second click to confirm.

### Profiles

Profiles 1–3 keep separate lighting, Feel, and per-key settings. Each card shows its effect, press point, and Rapid Trigger setting. Switching profiles writes the selected profile and attempts to apply all of its settings. If only part of that operation succeeds, the Profiles page offers a recovery action.

Give the selected profile a **Name**; it appears on the cards, in the menu-bar menu, and under **Automatic profiles**. **Copy settings** replaces the profile chosen in **Copy to** with this one's settings and keeps that profile's name; **Reset profile** returns the selected profile to defaults. Both ask for a second click to confirm.

Use **Export profile…** to save the current profile as a `.zenbladeprofile` file. **Import profile…** validates a profile file, confirms before replacing the current local profile, and applies it when the keyboard is connected. Exports include the profile's SOCD pairs once they have been loaded or saved in **Advanced**.

### Advanced

Expand the section you need, then select **Load keyboard** before editing advanced controls. This reads the real onboard configuration instead of assuming defaults.

- **Key remapping** edits one physical key on one of the six hardware layers. Click the key on the drawing (or use the list), then choose its assignment from the grouped list. Hover a key to see its current assignment. Escape remains protected because the firmware rejects remapping it.
- **SOCD pairs** provides ten slots per hardware profile with last-input, neutral, and dominant-key rules.
- **Macros** loads all sixteen hardware slots. Select **Record keys**, type the sequence, and press Escape or select **Stop recording**. Shortcuts such as Command-C are recorded with the modifier held, and function and navigation keys are captured. Delays and ASCII text can also be added directly. The keyboard stores 4,000 bytes of macros across all slots; the page shows an error and **Save macros** is unavailable while they are over that limit.

Every advanced save reads the setting back from the keyboard and reports an error if the stored data does not match.

### System

The **System** page links spare keyboard keys to macOS without introducing an arbitrary script runner.

- **Key controls** offers two ways to press a key. **On its own** turns Home, Page Up, Page Down, or End into the selected function; media functions use verified onboard keycodes, so playback and volume work without the app window. **With modifiers** keeps the factory key and runs a desktop action, such as Command+Home to mute the microphone, while the keyboard is connected and Zenblade is running in the background. Each spare key can have one control.
- **Meeting setup** stores an input and output device independently for each profile. To switch to them, choose **Apply Meeting Setup** in the menu-bar menu, or add a key control for **Apply meeting setup**, **Switch to meeting microphone**, or **Switch to meeting output**.
- **Status map** colors a key while the microphone is muted or while an app or command you name is running. Click a key on the map to add a status there, or edit the one it already has. Each status has its own color, key or key row, and priority. A key can have both a control and a status.
- **Add status…** has ready-made statuses for a muted microphone, Codex, Claude Code, and Grok, which you can edit afterwards, and an option to make your own.

The Zenblade V2 firmware currently exposes whole-board lighting parameters but no per-key RGB framebuffer. The app therefore shows statuses on the keyboard drawing in its window and never replaces the physical keyboard’s selected lighting effect with a misleading whole-board color. The status engine and rendering output are isolated so a future verified per-key protocol or firmware can drive the same rules physically.

**Open at login** starts Zenblade quietly in the menu bar when you log in, so profiles and key controls are ready without opening the window. It is also in the menu-bar menu.

Key controls and statuses are stored inside each Zenblade profile and are included in profile exports. Pausing controls or removing a replacement restores Home, Page Up, Page Down, and End to their factory functions the next time controls are synced; modifier shortcuts are unregistered. Process matching and audio inspection remain entirely local to the Mac.

### Automatic profiles

Automatic profiles start with no apps. In **Profiles**:

1. Select **Add apps…**, then pick a running app or **Choose from Applications…** for any installed app.
2. Choose the profile each application should activate.
3. Choose a profile for **Other apps**, or leave it on **Don’t switch**.
4. Turn **Automatic profiles** on.

Rules match exact macOS bundle identifiers; the app does not assume or hardcode games, editors, or other applications. Turn the feature off from either the Profiles page or the menu-bar controller to pause switching without removing the apps.

### Menu bar and reconnect recovery

Zenblade remains available from the macOS menu bar when its window is closed. The menu provides the current connection state, the three profiles by name, **Lighting**, **Automatic profiles**, **Mute or Unmute Microphone**, **Apply Meeting Setup** (when the current profile has meeting devices), reconnect, **Open at Login**, and a shortcut back to the main window.

After sleep, wake, unlock, or a supported keyboard reconnect, the app reconnects to the keyboard automatically and restores the current profile without opening a device chooser. If the keyboard is unavailable, local settings remain intact and **Connect** stays available in the sidebar.

### Updates

Zenblade checks for a new version shortly after it starts and every few hours while it runs. When one is available, a card with the new version appears above the keyboard status in the sidebar; select **Install and relaunch** to install it. **Zenblade → Check for Updates…** checks immediately.
