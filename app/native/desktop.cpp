// A native PTY per window. acode and the box launcher retain ownership of tabs,
// environment, providers, permissions and shutdown. No web server is required.
#include <algorithm>
#include <array>
#include <filesystem>
#include <gtk/gtk.h>
#include <string>
#include <sys/wait.h>
#include <vector>
#include <vte/vte.h>

namespace fs = std::filesystem;
using namespace std::literals;
namespace {
struct Window {
  GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
  GtkWidget *bar = gtk_header_bar_new();
  VteTerminal *terminal = VTE_TERMINAL(vte_terminal_new());
  GtkWidget *panel = gtk_popover_new(nullptr);
  GtkWidget *form = gtk_grid_new();
  GtkWidget *font = gtk_font_button_new();
  GtkWidget *cursor = gtk_combo_box_text_new();
  GtkWidget *blink = gtk_check_button_new_with_label("Blink cursor");
  GtkWidget *bell = gtk_check_button_new_with_label("Audible bell");
  GtkWidget *height = gtk_spin_button_new_with_range(1, 2, .05);
  GtkWidget *width = gtk_spin_button_new_with_range(1, 1.6, .05);
  GtkWidget *pad = gtk_spin_button_new_with_range(0, 60, 2);
  GtkWidget *zoom = gtk_spin_button_new_with_range(60, 240, 5);
  GtkWidget *tint = gtk_color_button_new();
  GtkWidget *selection = gtk_color_button_new();
  GtkWidget *back = gtk_color_button_new();
  GtkWidget *profiles = gtk_combo_box_text_new();
  GKeyFile *prefs = g_key_file_new();
  fs::path file =
      fs::path(g_get_user_config_dir()) / "agent-code" / "desktop.ini";
  std::string profile = "terminal";
  int row = 0;
  bool fullscreen = false, loading = true;
  int result = 0;

  std::string read(const char *key, std::string fallback) {
    auto *s = g_key_file_get_string(prefs, profile.c_str(), key, nullptr);
    if (!s)
      return fallback;
    std::string value(s);
    g_free(s);
    return value;
  }
  double number(const char *key, double fallback) {
    if (!g_key_file_has_key(prefs, profile.c_str(), key, nullptr))
      return fallback;
    return g_key_file_get_double(prefs, profile.c_str(), key, nullptr);
  }
  void set(const char *key, double value) {
    g_key_file_set_double(prefs, profile.c_str(), key, value);
  }
  void put(const char *key, char *value) {
    if (!value)
      return;
    g_key_file_set_string(prefs, profile.c_str(), key, value);
    g_free(value);
  }
  void save() {
    GError *error = nullptr;
    g_mkdir_with_parents(file.parent_path().c_str(), 0700);
    if (!g_key_file_save_to_file(prefs, file.c_str(), &error)) {
      g_warning("Desktop settings: %s", error->message);
      g_error_free(error);
    }
  }
  void apply() {
    if (loading)
      return;
    auto *desc = gtk_font_chooser_get_font_desc(GTK_FONT_CHOOSER(font));
    if (desc) {
      vte_terminal_set_font(terminal, desc);
      put("font", pango_font_description_to_string(desc));
      pango_font_description_free(desc);
    }
    auto value = [&](GtkWidget *control, const char *key) {
      double v = gtk_spin_button_get_value(GTK_SPIN_BUTTON(control));
      set(key, v);
      return v;
    };
    vte_terminal_set_font_scale(terminal, value(zoom, "zoom") / 100);
    vte_terminal_set_cell_width_scale(terminal, value(width, "width"));
    vte_terminal_set_cell_height_scale(terminal, value(height, "height"));
    const int padding = value(pad, "padding");
    for (auto setter : {gtk_widget_set_margin_top, gtk_widget_set_margin_bottom,
                        gtk_widget_set_margin_start, gtk_widget_set_margin_end})
      setter(GTK_WIDGET(terminal), padding);
    const int shape = gtk_combo_box_get_active(GTK_COMBO_BOX(cursor));
    set("cursor", shape);
    vte_terminal_set_cursor_shape(terminal, static_cast<VteCursorShape>(shape));
    const bool flashing =
        gtk_toggle_button_get_active(GTK_TOGGLE_BUTTON(blink));
    const bool audible = gtk_toggle_button_get_active(GTK_TOGGLE_BUTTON(bell));
    set("blink", flashing);
    set("bell", audible);
    vte_terminal_set_cursor_blink_mode(
        terminal, flashing ? VTE_CURSOR_BLINK_ON : VTE_CURSOR_BLINK_OFF);
    vte_terminal_set_audible_bell(terminal, audible);
    auto color = [&](GtkWidget *button, const char *key) {
      GdkRGBA c{};
      gtk_color_chooser_get_rgba(GTK_COLOR_CHOOSER(button), &c);
      put(key, gdk_rgba_to_string(&c));
      return c;
    };
    auto caret = color(tint, "caret"),
         highlight = color(selection, "highlight"),
         bg = color(back, "background");
    vte_terminal_set_color_cursor(terminal, &caret);
    vte_terminal_set_color_highlight(terminal, &highlight);
    vte_terminal_set_color_background(terminal, &bg);
    auto *css = gtk_css_provider_new();
    auto *code = gdk_rgba_to_string(&bg);
    auto rule = "window {background-color: "s + code + "}";
    g_free(code);
    gtk_css_provider_load_from_data(css, rule.c_str(), -1, nullptr);
    auto *ctx = gtk_widget_get_style_context(window);
    if (background) {
      gtk_style_context_remove_provider(ctx, GTK_STYLE_PROVIDER(background));
      g_object_unref(background);
    }
    background = css;
    gtk_style_context_add_provider(ctx, GTK_STYLE_PROVIDER(css),
                                   GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
    save();
  }
  GtkCssProvider *background = nullptr;

  void load(bool defaults = false) {
    loading = true;
    if (defaults)
      g_key_file_remove_group(prefs, profile.c_str(), nullptr);
    const bool reading = profile == "Reading";
    const bool compact = profile == "Compact";
    gtk_font_chooser_set_font(GTK_FONT_CHOOSER(font),
                              read("font", "Monospace 12").c_str());
    gtk_spin_button_set_value(GTK_SPIN_BUTTON(zoom),
                              number("zoom", reading   ? 130
                                             : compact ? 85
                                                       : 100));
    gtk_spin_button_set_value(GTK_SPIN_BUTTON(height),
                              number("height", reading   ? 1.25
                                               : compact ? 1.0
                                                         : 1.1));
    gtk_spin_button_set_value(GTK_SPIN_BUTTON(width), number("width", 1));
    gtk_spin_button_set_value(GTK_SPIN_BUTTON(pad),
                              number("padding", reading   ? 24
                                                : compact ? 2
                                                          : 8));
    gtk_combo_box_set_active(GTK_COMBO_BOX(cursor),
                             std::clamp(int(number("cursor", 1)), 0, 2));
    gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(blink), number("blink", 0));
    gtk_toggle_button_set_active(GTK_TOGGLE_BUTTON(bell), number("bell", 0));
    auto color = [&](GtkWidget *w, const char *key, const char *fallback) {
      GdkRGBA c{};
      if (!gdk_rgba_parse(&c, read(key, fallback).c_str()))
        gdk_rgba_parse(&c, fallback);
      gtk_color_chooser_set_rgba(GTK_COLOR_CHOOSER(w), &c);
    };
    color(tint, "caret", "#fab283");
    color(selection, "highlight", "#325787");
    color(back, "background", "#0a0a0a");
    loading = false;
    apply();
  }
  void option(const char *label, GtkWidget *control, const char *signal) {
    auto *name = gtk_label_new(label);
    gtk_widget_set_halign(name, GTK_ALIGN_START);
    gtk_grid_attach(GTK_GRID(form), name, 0, row, 1, 1);
    gtk_grid_attach(GTK_GRID(form), control, 1, row++, 1, 1);
    g_signal_connect(
        control, signal,
        G_CALLBACK(+[](GtkWidget *, Window *self) { self->apply(); }), this);
  }
  GtkWidget *button(const char *icon, const char *label, GCallback fn) {
    auto *b = gtk_button_new_from_icon_name(icon, GTK_ICON_SIZE_BUTTON);
    gtk_widget_set_tooltip_text(b, label);
    gtk_header_bar_pack_end(GTK_HEADER_BAR(bar), b);
    g_signal_connect(b, "clicked", fn, this);
    return b;
  }
  void toggleFull() {
    fullscreen = !fullscreen;
    if (fullscreen)
      gtk_window_fullscreen(GTK_WINDOW(window));
    else
      gtk_window_unfullscreen(GTK_WINDOW(window));
  }
  bool key(GdkEventKey *event) {
    const auto mods = event->state & gtk_accelerator_get_default_mod_mask();
    if (event->keyval == GDK_KEY_F11 && !mods) {
      toggleFull();
      return true;
    }
    if (mods == (GDK_CONTROL_MASK | GDK_SHIFT_MASK)) {
      switch (gdk_keyval_to_lower(event->keyval)) {
      case GDK_KEY_c:
        vte_terminal_copy_clipboard_format(terminal, VTE_FORMAT_TEXT);
        return true;
      case GDK_KEY_v:
        vte_terminal_paste_clipboard(terminal);
        return true;
      case GDK_KEY_comma:
      case GDK_KEY_less:
        gtk_popover_popup(GTK_POPOVER(panel));
        return true;
      default:
        break;
      }
    }
    if (mods == GDK_CONTROL_MASK ||
        mods == (GDK_CONTROL_MASK | GDK_SHIFT_MASK)) {
      auto *spin = GTK_SPIN_BUTTON(zoom);
      switch (event->keyval) {
      case GDK_KEY_plus:
      case GDK_KEY_equal:
        gtk_spin_button_spin(spin, GTK_SPIN_STEP_FORWARD, 5);
        return true;
      case GDK_KEY_minus:
        gtk_spin_button_spin(spin, GTK_SPIN_STEP_BACKWARD, 5);
        return true;
      case GDK_KEY_0:
        gtk_spin_button_set_value(spin, 100);
        return true;
      }
    }
    return false;
  }
  void setup(const fs::path &root, const fs::path &folder, bool box) {
    if (box) {
      // Separate file per box so two windows never overwrite each other's
      // appearance.
      auto *hash =
          g_compute_checksum_for_string(G_CHECKSUM_SHA256, folder.c_str(), -1);
      file = file.parent_path() / ("desktop-"s + hash + ".ini");
      g_free(hash);
    }
    g_key_file_load_from_file(prefs, file.c_str(), G_KEY_FILE_NONE, nullptr);
    for (auto name : {"Standard", "Compact", "Reading"})
      gtk_combo_box_text_append(GTK_COMBO_BOX_TEXT(profiles), name, name);
    auto label = gtk_label_new("Profile");
    gtk_widget_set_halign(label, GTK_ALIGN_START);
    gtk_grid_attach(GTK_GRID(form), label, 0, row, 1, 1);
    gtk_grid_attach(GTK_GRID(form), profiles, 1, row++, 1, 1);
    auto *saved = g_key_file_get_string(prefs, "desktop", "profile", nullptr);
    if (!saved || !gtk_combo_box_set_active_id(GTK_COMBO_BOX(profiles), saved))
      gtk_combo_box_set_active(GTK_COMBO_BOX(profiles), 0);
    g_free(saved);
    profile = gtk_combo_box_get_active_id(GTK_COMBO_BOX(profiles));
    g_signal_connect(
        profiles, "changed", G_CALLBACK(+[](GtkComboBox *widget, Window *s) {
          if (auto *id = gtk_combo_box_get_active_id(widget)) {
            s->profile = id;
            g_key_file_set_string(s->prefs, "desktop", "profile", id);
            s->load();
          }
        }),
        this);
    gtk_window_set_title(GTK_WINDOW(window), "Agent Code");
    gtk_window_set_icon_from_file(GTK_WINDOW(window),
                                  (root / "web/icon.svg").c_str(), nullptr);
    gtk_window_set_default_size(GTK_WINDOW(window), number("windowWidth", 1340),
                                number("windowHeight", 860));
    gtk_window_set_titlebar(GTK_WINDOW(window), bar);
    gtk_header_bar_set_show_close_button(GTK_HEADER_BAR(bar), true);
    gtk_header_bar_set_title(GTK_HEADER_BAR(bar),
                             box ? "Agent Code · Box" : "Agent Code");
    gtk_header_bar_set_subtitle(GTK_HEADER_BAR(bar), folder.filename().c_str());
    auto *settings =
        button("preferences-system-symbolic", "Appearance  Ctrl+Shift+,",
               G_CALLBACK(+[](GtkButton *, Window *s) {
                 gtk_popover_popup(GTK_POPOVER(s->panel));
               }));
    button("view-fullscreen-symbolic", "Full screen  F11",
           G_CALLBACK(+[](GtkButton *, Window *s) { s->toggleFull(); }));
    button("edit-paste-symbolic", "Paste  Ctrl+Shift+V",
           G_CALLBACK(+[](GtkButton *, Window *s) {
             vte_terminal_paste_clipboard(s->terminal);
           }));
    button("edit-copy-symbolic", "Copy selection  Ctrl+Shift+C",
           G_CALLBACK(+[](GtkButton *, Window *s) {
             vte_terminal_copy_clipboard_format(s->terminal, VTE_FORMAT_TEXT);
           }));
    gtk_popover_set_relative_to(GTK_POPOVER(panel), settings);
    gtk_container_set_border_width(GTK_CONTAINER(form), 14);
    gtk_grid_set_column_spacing(GTK_GRID(form), 18);
    gtk_grid_set_row_spacing(GTK_GRID(form), 7);
    gtk_container_add(GTK_CONTAINER(panel), form);
    for (auto shape : {"Block", "I-beam", "Underline"})
      gtk_combo_box_text_append_text(GTK_COMBO_BOX_TEXT(cursor), shape);
    option("Typeface", font, "font-set");
    option("Zoom (%)", zoom, "value-changed");
    option("Line height", height, "value-changed");
    option("Letter spacing", width, "value-changed");
    option("Padding", pad, "value-changed");
    option("Cursor", cursor, "changed");
    option("Cursor color", tint, "color-set");
    option("Selection", selection, "color-set");
    option("Window canvas", back, "color-set");
    option("", blink, "toggled");
    option("", bell, "toggled");
    auto *reset = gtk_button_new_with_label("Restore appearance defaults");
    gtk_grid_attach(GTK_GRID(form), reset, 0, row, 2, 1);
    g_signal_connect(reset, "clicked",
                     G_CALLBACK(+[](GtkButton *, Window *s) { s->load(true); }),
                     this);
    gtk_widget_show_all(form);
    gtk_container_add(GTK_CONTAINER(window), GTK_WIDGET(terminal));
    vte_terminal_set_allow_hyperlink(terminal, true);
    vte_terminal_set_scrollback_lines(terminal, 10000);
    vte_terminal_set_mouse_autohide(terminal, true);
    load();
    g_signal_connect(
        window, "key-press-event",
        G_CALLBACK(+[](GtkWidget *, GdkEventKey *event, Window *s) -> gboolean {
          return gtk_window_get_focus(GTK_WINDOW(s->window)) ==
                     GTK_WIDGET(s->terminal) &&
                 s->key(event);
        }),
        this);
    g_signal_connect(panel, "closed", G_CALLBACK(+[](GtkWidget *, Window *s) {
                       gtk_widget_grab_focus(GTK_WIDGET(s->terminal));
                     }),
                     this);
    g_signal_connect(
        window, "destroy",
        G_CALLBACK(+[](GtkWidget *, Window *) { gtk_main_quit(); }), this);
    g_signal_connect(window, "configure-event",
                     G_CALLBACK(+[](GtkWidget *, GdkEventConfigure *e,
                                    Window *s) -> gboolean {
                       if (!s->fullscreen &&
                           !gtk_window_is_maximized(GTK_WINDOW(s->window))) {
                         s->set("windowWidth", e->width);
                         s->set("windowHeight", e->height);
                       }
                       return false;
                     }),
                     this);
    gtk_widget_show_all(window);
    gtk_widget_grab_focus(GTK_WIDGET(terminal));
  }
  void spawn(const fs::path &folder, std::vector<std::string> &args) {
    std::vector<char *> argv;
    for (auto &arg : args)
      argv.push_back(arg.data());
    argv.push_back(nullptr);
    g_signal_connect(terminal, "child-exited",
                     G_CALLBACK(+[](VteTerminal *, int status, Window *s) {
                       s->result = WIFEXITED(status) ? WEXITSTATUS(status) : 1;
                       gtk_widget_destroy(s->window);
                     }),
                     this);
    vte_terminal_spawn_async(
        terminal, VTE_PTY_DEFAULT, folder.c_str(), argv.data(), nullptr,
        G_SPAWN_DEFAULT, nullptr, nullptr, nullptr, -1, nullptr,
        +[](VteTerminal *term, GPid, GError *error, gpointer data) {
          if (!term || !error)
            return;
          auto *s = static_cast<Window *>(data);
          s->result = 1;
          vte_terminal_feed(term, error->message, -1);
        },
        this);
  }
  ~Window() {
    save();
    if (background)
      g_object_unref(background);
    g_key_file_unref(prefs);
  }
};
} // namespace

int main(int argc, char **argv) {
  g_set_application_name("Agent Code");
  g_set_prgname("acode-app");
  if (!gtk_init_check(nullptr, nullptr)) {
    g_printerr("Agent Code needs a graphical desktop.\n");
    return 1;
  }
  const auto root = fs::canonical("/proc/self/exe").parent_path().parent_path();
  const bool box = argc > 1 && argv[1] == "--box"sv;
  int first = box ? 3 : 1;
  fs::path folder = fs::current_path();
  if (box && argc < 3) {
    g_printerr("Use acode-app --box PATH\n");
    return 2;
  }
  if (box)
    folder = fs::absolute(argv[2]);
  else if (argc > 1 && fs::is_directory(argv[1])) {
    folder = fs::absolute(argv[1]);
    ++first;
  }
  if (!fs::is_directory(folder)) {
    g_printerr("No such folder\n");
    return 2;
  }
  folder = fs::canonical(folder);
  auto launcher =
      box ? folder / "box/scripts/acode-box.sh" : root / "bin/acode";
  if (!fs::is_regular_file(launcher)) {
    g_printerr("Agent Code launcher is missing.\n");
    return 2;
  }
  std::vector<std::string> args{launcher.string()};
  if (box) {
    args.push_back("run");
    args.push_back("--");
  }
  for (int i = first; i < argc; ++i)
    args.emplace_back(argv[i]);
  g_setenv("COLORTERM", "truecolor", true);
  g_setenv("PWD", folder.c_str(), true);
  Window app;
  app.setup(root, folder, box);
  app.spawn(folder, args);
  gtk_main();
  return app.result;
}
