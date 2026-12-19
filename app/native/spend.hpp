#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <limits>
#include <memory>
#include <node_api.h>
#include <vector>

// The same readings drive the terminal footer, sidebar, remote clients and
// pause decisions. Only append when a message's price increases. A late
// subagent record invalidates the sums from its timestamp onward.
namespace spend {
struct Entry {
  double at;
  double delta;
  long double cumulative{};
};

class Timeline {
  std::vector<Entry> items;
  size_t dirty{};

  void update() {
    if (dirty == items.size())
      return;
    auto first = items.begin() + dirty;
    std::sort(first, items.end(),
              [](const Entry &a, const Entry &b) { return a.at < b.at; });
    if (dirty && (first - 1)->at > first->at) {
      auto pos = std::lower_bound(
          items.begin(), first, first->at,
          [](const Entry &item, double at) { return item.at < at; });
      dirty = pos - items.begin();
      std::inplace_merge(
          pos, first, items.end(),
          [](const Entry &a, const Entry &b) { return a.at < b.at; });
    }
    long double total = dirty ? items[dirty - 1].cumulative : 0;
    for (; dirty < items.size(); ++dirty) {
      total += items[dirty].delta;
      items[dirty].cumulative = total;
    }
  }
  long double before(double at) const {
    const auto it = std::lower_bound(
        items.begin(), items.end(), at,
        [](const Entry &item, double t) { return item.at < t; });
    return it == items.begin() ? 0 : (it - 1)->cumulative;
  }

public:
  void add(double at, double amount) { items.push_back({at, amount}); }
  double sum(double start, double end) {
    if (!(start < end))
      return 0;
    update();
    return static_cast<double>(before(end) - before(start));
  }
  void discard(double cutoff) {
    update();
    const auto first = std::upper_bound(
        items.begin(), items.end(), cutoff,
        [](double t, const Entry &item) { return t < item.at; });
    if (first == items.begin())
      return;
    items.erase(items.begin(), first);
    dirty = 0;
  }
};

enum class Action { Add, Sum, Discard };

template <Action action>
napi_value call(napi_env env, napi_callback_info info) {
  napi_value self, argv[2], result;
  void *data{};
  constexpr size_t count = action == Action::Discard ? 1 : 2;
  size_t n = count;
  double a{}, b{};
  if (napi_get_cb_info(env, info, &n, argv, &self, nullptr) != napi_ok ||
      n != count || napi_unwrap(env, self, &data) != napi_ok || !data ||
      napi_get_value_double(env, argv[0], &a) != napi_ok ||
      (count == 2 && napi_get_value_double(env, argv[1], &b) != napi_ok)) {
    napi_throw_type_error(env, nullptr, "Invalid spend arguments");
    return nullptr;
  }
  auto &timeline = *static_cast<Timeline *>(data);
  double value = 0;
  try {
    if constexpr (action == Action::Add) {
      if (std::isfinite(a) && std::isfinite(b))
        timeline.add(a, b);
    } else if constexpr (action == Action::Discard)
      timeline.discard(a);
    else
      value = timeline.sum(a, b);
  } catch (...) {
    napi_throw_error(env, nullptr, "Cannot update usage totals");
    return nullptr;
  }
  napi_create_double(env, value, &result);
  return result;
}

inline napi_value create(napi_env env, napi_callback_info) {
  napi_value result;
  napi_create_object(env, &result);
  auto *timeline = new (std::nothrow) Timeline;
  if (!timeline || napi_wrap(
                       env, result, timeline,
                       [](napi_env, void *data, void *) {
                         delete static_cast<Timeline *>(data);
                       },
                       nullptr, nullptr) != napi_ok) {
    delete timeline;
    napi_throw_error(env, nullptr, "Cannot create usage timeline");
    return nullptr;
  }
  constexpr napi_property_descriptor methods[] = {
      {"add", nullptr, call<Action::Add>, nullptr, nullptr, nullptr,
       napi_default, nullptr},
      {"sum", nullptr, call<Action::Sum>, nullptr, nullptr, nullptr,
       napi_default, nullptr},
      {"discard", nullptr, call<Action::Discard>, nullptr, nullptr, nullptr,
       napi_default, nullptr},
  };
  napi_define_properties(env, result, std::size(methods), methods);
  return result;
}
} // namespace spend
