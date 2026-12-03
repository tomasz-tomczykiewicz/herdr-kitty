// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, shared, window, exec, checking, home, appHome } from "herdr";
import { pick, focusCommand, pngFor } from "./pick.js";

const NOTIFIER = `${home()}/Applications/Herdr Notifier.app/Contents/MacOS/terminal-notifier`; // terminal-notifier with the Herdr icon
const HOME = appHome();
const HERDR_APP = "/Applications/Herdr.app/Contents/MacOS/Herdr"; // herdr-app

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

export default class Toast extends View {
  // While another app is in front, also post it to macOS; clicking it opens Herdr on the agent.
  init(_props, cx) {
    if (checking() || window().active) return;
    const p = props() ?? {};
    const about = pick(p, shared("kitty.agents"));
    const args = [
      "-title", about?.title ?? p.title ?? "Herdr",
      "-message", about?.subtitle ?? (p.body || " "),
      "-group", `herdr-${about?.address ?? p.title ?? "toast"}`,
      "-activate", "dev.herdr.app",
    ];
    const click = focusCommand(HERDR_APP, p.action, about?.address);
    if (click) args.push("-execute", click);
    const png = pngFor(HOME, about?.cat);
    if (png) args.push("-contentImage", png);
    cx.spawn(async () => {
      try { await exec(NOTIFIER, args); } catch (e) { console.log(`kitty-toast: system notification failed: ${e}`); }
    });
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    // About an agent: its task first, then its folder and state, with its kitten.
    const about = login ? null : pick(p, shared("kitty.agents"));
    const icon = about?.cat ?? p.icon; // kitty-agents shares the kitten's image path
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(12))
      .when(!p.fitHeight, (el) => el.size_full())
      .px(18)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(icon ? image(icon).w(about?.cat ? 22 : 18).h(about?.cat ? 22 : 18).flex_none() : div().size(8).rounded(4).flex_none().bg(t[DOT[p.level] ?? "accent"]))
      .child(
        v_flex()
          .flex_1()
          .overflow_hidden()
          .child(text(login ? `${login[1]} needs a login: run` : about?.title ?? p.title ?? "").font_semibold().text_size(13).text_color(t.foreground))
          .when(!login && Boolean(about?.subtitle ?? p.body), (el) => el.child(text(about?.subtitle ?? p.body).text_size(12).text_color(t.muted)))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      );
  }
}
