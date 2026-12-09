// Draws a toast in the window: a general notification, an agent alert the notification app
// could not take, or a fallback toast. Herdr gives a toast mod other than its own a 340×72 card.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { dotColor, firstLine, bodyLines } from "../../core/domain/toast-look.js";

// Text sizes times about 1.4 sit just under the line height text is drawn with (about 1.6).
const ROW_MIN = 1.4;

// renderToast(toast, theme, { copied, open, copy }) → the element.
//   toast: core/app/toast.js's look. copied: the login command was copied. open(): the card was
//   clicked (run the action, close). copy(cx): the Copy button was clicked.
export function renderToast(toast, t, { copied, open, copy }) {
  // A row may shrink a little, which is how a title with three body lines fits the 72-pixel card,
  // but never below ROW_MIN times its text size: an overflow_hidden row would otherwise shrink to
  // nothing and a longer body's rows would squeeze onto each other. Past that the rows keep their
  // height and the card cuts the rest at its bottom.
  const row = (text, size) => div().text_size(size).min_h(size * ROW_MIN).truncate().child(firstLine(text));
  const mark = toast.icon
    ? image(toast.icon).w(18).h(18).flex_none()
    : div().size(8).rounded(4).flex_none().bg(t[dotColor(toast.level)]);
  const login = toast.login;
  // max_h_full: a body taller than the card is cut at the card's bottom, its top rows kept.
  const lines = v_flex()
    .flex_1()
    .max_h_full()
    .overflow_hidden()
    .child(row(login ? `${login.machine} needs a login: run` : toast.title, 13).font_semibold().text_color(t.foreground))
    .when(!login && toast.body !== null, (el) => el.children(bodyLines(toast.body).map((line) => row(line, 12).text_color(t.muted))))
    .when(Boolean(login), (el) => el.child(h_flex().flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().tooltip(login?.command ?? "").text_size(12).text_color(t.muted).child(login?.command ?? ""))
      .child(div().id("toast-login-copy").flex_none().px(6).py(3).rounded(4).bg(t.raised)
        .text_size(12).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => { cx.stop_propagation(); copy(cx); })
        .child(copied ? "Copied" : "Copy"))))
    // The notice may take two lines: it says where to turn notifications on.
    .when(toast.notice !== null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(toast.notice)));
  return h_flex()
    .id("toast")
    .size_full()
    .px(18)
    .gap(12)
    .items_center()
    .bg(t.popover)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(() => open())
    .child(mark)
    .child(lines);
}
