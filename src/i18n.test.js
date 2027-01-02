import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { availableLocales, translate, selectInitialLocale } from "./i18n.js";
import { catalogs, productManualUrl } from "./locales/index.js";

test("the language menu lists each locale by its native name with English as fallback", () => {
  assert.equal(translate("Home", "en"), "Home");
  assert.equal(translate("Home", "zh-CN"), "首页");
  assert.equal(translate("Home", "ja-JP"), "ホーム");
  assert.deepEqual(availableLocales(), [
    { code: "en", nativeName: "EN" },
    { code: "zh-CN", nativeName: "中文" },
    { code: "ja-JP", nativeName: "日本語" },
  ]);
});

test("all catalogs include the same messages, named values and working pattern matches", () => {
  const localized = catalogs.filter(item => item.messages);
  const keys = Object.keys(localized[0].messages).sort();
  const names = text => text.match(/\{\w+\}/g)?.sort() ?? [];
  for (const { code, messages } of localized) {
    assert.deepEqual(Object.keys(messages).sort(), keys, code);
    for (const [source, result] of Object.entries(messages)) {
      assert.ok(result.trim(), `${code}: ${source}`);
      assert.deepEqual(names(result), names(source), `${code}: ${source}`);
      // Use distinct inputs so reordered or partially matched messages fail.
      const values = new Map(names(source).map((name, index) => [name, String(index + 1)]));
      const render = text => text.replace(/\{\w+\}/g, name => values.get(name));
      assert.equal(translate(render(source), code), render(result), `${code}: ${source}`);
    }
  }
});

test("Japanese distinguishes USB reports, ADC resolution, stick processing and physical actions", () => {
  const ja = source => translate(source, "ja-JP");
  assert.equal(ja("Poll rate"), "USB 送信頻度");
  assert.equal(ja("Sampling depth"), "量子化ビット数");
  assert.equal(ja("Smoothing"), "平滑化");
  assert.equal(ja("Left stick curve"), "左スティックの応答曲線");
  assert.equal(ja("R2 initial travel deadzone exact value"), "R2 の押し始めの不感帯を数値で指定");
  assert.equal(ja("Right stick input 91.5% output 94%"), "右スティックの入力 91.5%、出力 94%");
  assert.equal(ja("Square"), "Square");
  assert.equal(ja("Square shape"), "正方形");
  assert.equal(ja("Press L2 and R2 fully together"), "L2 と R2 を同時に奥まで押してください");
  assert.equal(ja("Release R2 completely"), "R2 から指を離してください");
  assert.equal(ja("Trigger mode"), "再生条件");
  assert.equal(ja("Pause"), "待機");
  assert.equal(ja("Update draft"), "下書きを更新");
  assert.equal(ja("Macro 3 cannot hold forever in Once mode."), "マクロ 3 の再生条件が「1 回」のときは「最終入力を保持」を選べません。");
  assert.equal(ja("Downgrade 0.8.4 to 0.8.3?"), "0.8.4 から 0.8.3 にダウングレードしますか？");
  assert.equal(ja("Explain $&"), "$&の説明");
});

test("Japanese labels reflect the target control and distinguish a connection from a page", () => {
  const ja = source => translate(source, "ja-JP");
  assert.equal(ja("Accessories"), "拡張");
  assert.equal(ja("Accessory"), "接続機器");
  assert.equal(ja("Onboard expansion"), "基板上の拡張端子");
  assert.equal(ja("21 / 63 bytes"), "21 / 63 バイト");
  assert.equal(ja("0 / 63 bytes"), "0 / 63 バイト");
  assert.equal(ja("Discard and disconnect"), "変更を破棄して切断");
  assert.equal(ja("Discard & leave"), "破棄して移動");
  assert.equal(ja("Save and disconnect"), "保存して切断");
  assert.equal(ja("Switch and restart"), "切り替えて再起動");
  assert.equal(ja("Save and restart"), "保存して再起動");
  assert.equal(ja("Right stick outer deadzone"), "右スティックの外側の不感帯");
  for (const channel of ["L2", "R2"]) {
    assert.equal(ja(`${channel} initial travel deadzone`), `${channel} の${ja("Initial travel deadzone")}`);
    assert.equal(ja(`${channel} full press deadzone exact value`), `${channel} の${ja("Full press deadzone")}を数値で指定`);
  }
});

test("Japanese UI terms stay consistent across controls, hints and validation", () => {
  const ja = source => translate(source, "ja-JP");
  assert.equal(ja("Hold last"), ja("Hold last step"));
  assert.ok(ja("Hold last requires While held or Toggle.").includes(ja("Hold last")));
  assert.ok(ja("Combo 2 leader is not a member.").includes(ja("Leader")));
  assert.ok(ja("External ADC · coming later").startsWith(ja("External ADC")));
  assert.ok(ja("Configured report rate").startsWith(ja("Poll rate")));
  assert.ok(ja("Measured report rate").startsWith(ja("Poll rate")));
  assert.equal(ja("Poll rate"), ja("Poll Rate"));
  assert.doesNotMatch(ja("Neutral requires 16 unique samples."), /異なる/);
  assert.match(ja("Neutral requires 16 unique samples."), /16 回分/);
  assert.match(ja("Trigger release requires 32 unique samples."), /32 回分/);
});

test("the Japanese manual link identifies the available English edition", () => {
  assert.equal(productManualUrl("ja-JP"), productManualUrl("en"));
  assert.equal(productManualUrl("zh-CN"), "https://docs.proshock.pro/");
  assert.match(translate("Read the manual", "ja-JP"), /英語版/);
});

test("release notes from the firmware catalog have a translation in every non-English locale", () => {
  const releases = JSON.parse(readFileSync(new URL("../public/firmware/releases.json", import.meta.url), "utf8"));
  for (const { changes } of Object.values(releases).flat()) {
    for (const note of changes ?? []) {
      for (const { code, messages } of catalogs) {
        if (messages) assert.ok(messages[note], `${code}: ${note}`);
      }
    }
  }
});

test("Japanese OLED details keep the units and distinguish a still image from video frames", () => {
  assert.equal(translate("1 frame · 0.75 KiB", "ja-JP"), "1 コマ · 0.75 KiB");
  assert.equal(translate("45 frames · 33.75 KiB", "ja-JP"), "45 コマ · 33.75 KiB");
  assert.match(translate("Status shows USB report rate, current Profile and ADC bit depth.", "ja-JP"), /USB 送信頻度/);
});

test("short navigation and the Diagnostic menu item have Chinese labels", () => {
  const labels = ["Home", "Config", "Calibrate", "Update", "Accessories", "About", "Diagnostic"];
  assert.deepEqual(labels.map(label => translate(label, "zh-CN")), ["首页", "配置", "校准", "更新", "附件", "关于", "诊断"]);
});

test("competitive-play risk warning is available in Chinese", () => {
  assert.equal(translate("Online-play ban risk", "zh-CN"), "在线游戏封号风险");
  assert.equal(
    translate(
      "Macros and RC filtering may violate game or tournament rules. Use them at your own risk; account bans are your responsibility.",
      "zh-CN",
    ),
    "宏功能和 RC 滤波可能违反游戏或赛事规则；使用后导致封号，后果自负。",
  );
});

test("source-message placeholders preserve runtime values", () => {
  assert.equal(translate("Slot 4", "zh-CN"), "槽位 4");
  assert.equal(
    translate("3/4 returns recorded · 16/16 ready", "zh-CN"),
    "已记录 3/4 次回中 · 待采样窗口 16/16",
  );
  assert.equal(translate("7/16 adjusted", "zh-CN"), "已调整 7/16");
  assert.equal(
    translate("Left stick sector 12 raw value", "zh-CN"),
    "左摇杆扇区 12 原始数值",
  );
  assert.equal(translate("Right stick sector 2 raw value", "zh-CN"), "右摇杆扇区 2 原始数值");
  assert.equal(translate("Output at 48.3% input", "zh-CN"), "输入 48.3% 时的输出百分比");
  assert.equal(translate("Right stick input 91.5% output 94%", "zh-CN"), "右摇杆输入 91.5% 输出 94%");
  assert.equal(translate("Untranslated firmware status", "zh-CN"), "Untranslated firmware status");
});

test("trigger curves keep the channel and numeric values in Chinese", () => {
  for (const channel of ["L2", "R2"]) {
    assert.equal(translate(`${channel} curve`, "zh-CN"), `${channel} 曲线`);
    assert.equal(translate(`${channel} curve preset`, "zh-CN"), `${channel} 曲线预设`);
    assert.equal(translate(`${channel} initial travel deadzone`, "zh-CN"), `${channel} 起始死区`);
    assert.equal(translate(`${channel} full press deadzone exact value`, "zh-CN"), `${channel} 末端死区精确值`);
    assert.equal(translate(`${channel} input 12.5% output 7%`, "zh-CN"), `${channel} 输入 12.5% 输出 7%`);
  }
});

test("analog calibration modes and progress are available in Chinese", () => {
  assert.equal(translate("Analog Calibration", "zh-CN"), "校准");
  assert.equal(translate("Quick · Default", "zh-CN"), "快速 · 默认");
  assert.equal(
    translate("2/4 returns recorded · 7/16 center samples", "zh-CN"),
    "已记录 2/4 次回中 · 中心样本 7/16",
  );
});

test("Configurator Apply action and states are available in Chinese", () => {
  assert.equal(translate("Apply current settings", "zh-CN"), "应用当前设置");
  assert.equal(translate("Applying…", "zh-CN"), "正在应用…");
  assert.equal(translate("Current settings", "zh-CN"), "当前设置");
  assert.notEqual(
    translate("Apply sends current changes to firmware RAM. Save persists them to flash.", "zh-CN"),
    "Apply sends current changes to firmware RAM. Save persists them to flash.",
  );
});

test("button debounce control is available in Chinese", () => {
  assert.equal(translate("Button response", "zh-CN"), "按键响应");
  assert.equal(translate("Button debounce", "zh-CN"), "按键消抖");
  assert.equal(translate("Button debounce duration", "zh-CN"), "按键消抖时间");
  assert.equal(translate("4 ms · 32 samples", "zh-CN"), "4 ms · 32 个样本");
});

test("rounded-square stick mode is available in Chinese", () => {
  assert.equal(translate("Rounded square", "zh-CN"), "方圆形");
  assert.equal(translate("Rounded-square preset", "zh-CN"), "方圆形预设");
});

test("physical controller labels match the artwork in every locale", () => {
  const labels = [
    "Square", "Cross", "Circle", "Triangle", "Create", "Share", "Options",
    "Touchpad", "Trackpad", "D-pad", "D-pad Up", "D-pad Right",
    "D-pad Down", "D-pad Left",
  ];
  for (const { code } of availableLocales()) {
    labels.forEach(label => assert.equal(translate(label, code), label));
  }
});

test("firmware progress safety warning is available in Chinese", () => {
  assert.equal(
    translate("Do not disconnect USB during the upgrade", "zh-CN"),
    "升级期间请勿断开 USB",
  );
  assert.equal(
    translate("Back to firmware selection", "zh-CN"),
    "返回固件选择",
  );
});

test("right-corner notifications are available in Chinese", () => {
  const notifications = [
    "Profile exported without physical calibration.",
    "Full device backup exported.",
    "Profile imported to Slot 2 as a draft.",
    "Controller reconnected. Unsaved work was preserved.",
    "Connect the controller before opening Analog Calibration.",
    "WebHID disconnected. The game controller remains available.",
    "WebHID disconnected. Unsaved work was preserved in this page.",
    "WebHID disconnected. The game controller may remain available.",
    "Draft applied to firmware RAM.",
    "Configuration saved and verified.",
    "Applied changes were rolled back to the saved configuration.",
    "This browser does not support WebHID.",
    "The selected controller does not expose configuration Feature Report 0xF0.",
    "Device is not connected.",
    "Another request is already in flight.",
    "Timed out waiting for WebHID response.",
    "Drained stale WebHID transaction 7 while waiting for 8.",
    "Unexpected WebHID protocol version 3.",
    "Unexpected WebHID response 0x10 while waiting for 0x11.",
    "Chunk metadata mismatch.",
    "Profile file is not valid JSON.",
    "File is not a ProShock document.",
    "Unknown file format.",
    "This file was created by a newer tool version.",
    "File checksum does not match.",
    "Choose a Profile file, not a full device backup.",
    "Profile must be 668 bytes.",
    "Profile version requires an explicit migration.",
    "Profile contains an invalid response curve.",
    "Profile contains an invalid Resolver configuration.",
    "command 0x14: BAD_CONFIG",
    "Unexpected analog snapshot size: 52",
  ];

  notifications.forEach((message) => {
    assert.notEqual(translate(message, "zh-CN"), message, message);
  });
});

test("macro editing and recording feedback are localized without translating controller labels", () => {
  assert.equal(translate("Complete editing", "zh-CN"), "完成编辑");
  assert.equal(translate("Remaining steps: 3", "zh-CN"), "剩余步骤：3");
  assert.equal(translate("Stored duration: 8 ms", "zh-CN"), "实际存储时长：8 毫秒");
  assert.equal(translate("Step 2: Enter a duration from 4 to 1020 ms.", "zh-CN"), "步骤 2：请输入 4–1020 毫秒的时长。");
  assert.equal(translate("Controller disconnected. Recording stopped; captured steps were preserved.", "zh-CN"), "手柄已断开，录制已停止，已捕获的步骤已保留。");
});

test("initial locale follows supported browser preferences unless manually selected", () => {
  assert.equal(selectInitialLocale("", ["ja", "en-US"]), "ja-JP");
  assert.equal(selectInitialLocale("", ["fr-FR", "ja-JP"]), "ja-JP");
  assert.equal(selectInitialLocale("ja", ["zh-CN"]), "ja-JP");
  assert.equal(selectInitialLocale("zh-CN", ["ja-JP"]), "zh-CN");
  assert.equal(selectInitialLocale("", ["zh-CN", "en-US"]), "zh-CN");
  assert.equal(selectInitialLocale("auto", ["zh-CN", "en-US"]), "zh-CN");
  assert.equal(selectInitialLocale("", ["en-US", "zh-CN"]), "en");
  assert.equal(selectInitialLocale("", ["fr-FR", "zh-TW"]), "zh-CN");
  assert.equal(selectInitialLocale("en", ["zh-CN"]), "en");
  assert.equal(selectInitialLocale("invalid", ["zh-Hans-CN"]), "zh-CN");
  assert.equal(selectInitialLocale("", ["fr-FR"]), "en");
  assert.equal(selectInitialLocale("", []), "en");
});


test('calibration safety dialog keeps the resistor-jumper short-circuit warning in Chinese', () => {
  assert.equal(translate("Don't show this again", "zh-CN"), "不再提示");
  assert.equal(translate(
    "When using a TMR stick from another controller, you must change the power resistor jumper. Otherwise the power supply will short-circuit.",
    "zh-CN",
  ), "使用其他手柄的 TMR 摇杆必须修改供电电阻跳线，否则会造成电源短路！");
});
