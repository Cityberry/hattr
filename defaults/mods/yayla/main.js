// HATTR: the window's right edge in the shown yayla's color, so a switch
// reads at a glance. The switcher itself is in the tab row (sheet-tabs/yayla.js).
import { View, div } from "gpui-kit";
import { theme, yaylas } from "herdr";

export default class YaylaEdge extends View {
  render() {
    const t = theme();
    const current = yaylas().find(y => y.current);
    return div().id("yayla-edge").size_full().bg(current?.color ?? t.chrome);
  }
}
