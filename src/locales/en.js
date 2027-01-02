/** @file Canonical help text keyed by the setting IDs used by HelpTip. */
export const HELP_CONTENT = Object.freeze({
  R01: { title: "Apply and Save", body: "Apply changes take effect now but are lost after power-off. To keep them, Apply first and then Save." },
  R02: { title: "Poll rate", body: "A higher poll rate can lower input latency, but also puts more load on the computer." },
  R03: { title: "Button debounce", body: "A shorter debounce time makes rapid presses easier to register, but contact bounce may cause one press to register more than once." },
  R04: { title: "Boot profile", body: "Choose the Profile you use most often. It becomes active on the next power-up; changing this setting does not switch the current Profile immediately." },
  R05: { title: "Ribbon mode", body: "Select HML when an HML ribbon cable is installed. Depending on the trigger hardware, you may also need to invert and calibrate the triggers." },
  R06: { title: "Sampling depth", body: "Higher sampling depth can represent finer stick changes, though the stick's own accuracy has a limit." },
  R07: { title: "Hardware direction", body: "A nonstandard PS4 stick may move in the opposite direction. Invert an axis if the preview moves opposite to the stick, then calibrate it." },
  R08: { title: "Inner deadzone", body: "Add a small inner deadzone if a released stick drifts on its own. If it stays centered, you can leave this at zero. Anti-deadzone instead amplifies this region by 0–5× and joins the outer curve continuously. It is ignored at 0%; center noise is amplified too." },
  R09: { title: "Outer deadzone", body: "Increase the outer deadzone to reach the last curve point earlier." },
  R10: { title: "Response curve", body: "The curve controls how physical stick movement becomes controller output. The horizontal axis is input, the vertical axis is output; changing the curve changes the feel." },
  R12: { title: "Smoothing", body: "Smoothing reduces high-frequency jitter, often caused by stick mechanics or electrical noise." },
  R13: { title: "Boost", body: "Boost makes the stick respond more strongly when you begin moving it." },
  R14: { title: "Boost frequency range", body: "Fast and slow cutoff together determine which movements Boost emphasizes. Start with the defaults, then adjust their gap and compare the chart below." },
  R15: { title: "Boost gain", body: "Increasing gain strengthens Boost; zero adds no boost. Increase it gradually, and back off if movement overshoots or jitters." },
});
