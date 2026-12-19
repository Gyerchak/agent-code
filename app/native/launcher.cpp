// Linux launch path shared by acode, acode-web and their box equivalents.
// Reuse the Node runtime recorded at build time only if the selected executable
// still matches. Leave installation, version discovery and rebuilds to bin/.
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <string>
#include <string_view>
#include <unistd.h>
#include <vector>

namespace fs = std::filesystem;
using namespace std::literals;

namespace {
int run(const fs::path &program, std::vector<std::string> args, int count,
        char **values) {
  std::vector<char *> argv;
  for (auto &arg : args)
    argv.push_back(arg.data());
  argv.insert(argv.end(), values, values + count);
  argv.push_back(nullptr);
  return execv(program.c_str(), argv.data());
}

bool current(const fs::path &root, const fs::path &runtime,
             const fs::path &stamp) {
  const auto bundle = root / "dist/index.js";
  if (!fs::is_regular_file(bundle) || !fs::is_regular_file(runtime) ||
      fs::last_write_time(runtime) > fs::last_write_time(stamp))
    return false;
  const auto built = fs::last_write_time(bundle);
  for (const auto &entry : fs::recursive_directory_iterator(root / "src"))
    if (entry.is_regular_file() && entry.last_write_time() > built)
      return false;
  return true;
}
} // namespace

int main(int argc, char **argv) {
  if (argc < 3)
    return 2;
  const std::string mode(argv[1]);
  if (mode != "acode" && mode != "acode-web")
    return 2;
  const auto root = fs::canonical("/proc/self/exe").parent_path().parent_path();
  const auto stamp = root / "dist/runtime.path";
  try {
    std::ifstream file(stamp);
    std::string runtime;
    if (std::getline(file, runtime) && !runtime.empty() && argv[2][0] &&
        fs::equivalent(runtime, argv[2]) && current(root, runtime, stamp)) {
      if (mode == "acode-web") {
        run(runtime, {runtime, (root / "web/launch.mjs").string()}, argc - 3,
            argv + 3);
      } else {
        const auto *display = getenv("WAYLAND_DISPLAY");
        if (const auto *saved = getenv("ACODE_WAYLAND_DISPLAY");
            saved && *saved && (!display || !*display))
          setenv("WAYLAND_DISPLAY", saved, 1);
        run(runtime,
            {runtime, "--experimental-ffi", "--no-warnings",
             (root / "dist/index.js").string()},
            argc - 3, argv + 3);
      }
    }
  } catch (const fs::filesystem_error &) {
    // Removed runtime, source checkout in progress, or an inaccessible file.
  }
  const auto fallback = root / "bin" / mode;
  setenv("ACODE_RECOVER_LAUNCH", "1", 1);
  run(fallback, {fallback.string()}, argc - 3, argv + 3);
  return 126;
}
