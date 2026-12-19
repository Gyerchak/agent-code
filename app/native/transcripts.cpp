#include "spend.hpp"
// The filesystem walk, line framing and JSON parsing all run outside the UI
// thread. Only usage metadata crosses the binding. Never hand a transcript body
// back to JS.
#include <algorithm>
#include <array>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <memory>
#include <node_api.h>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>
#include <yyjson.h>

namespace {
namespace fs = std::filesystem;
using namespace std::chrono;
using namespace std::literals;
using Document = std::unique_ptr<yyjson_doc, decltype(&yyjson_doc_free)>;
using Output = std::unique_ptr<yyjson_mut_doc, decltype(&yyjson_mut_doc_free)>;

struct Job {
  napi_async_work work{};
  napi_deferred promise{};
  std::string path, error, result;
  int64_t start{}, end{};
  bool listing{}, tail{}, codex{};
};

const char *field(yyjson_val *obj, const char *name) {
  return yyjson_get_str(yyjson_obj_get(obj, name));
}

void record(yyjson_mut_doc *doc, yyjson_mut_val *rows, std::string_view line,
            bool codex) {
  if (codex
          ? !line.contains("\"token_count\""sv)
          : !line.contains("\"usage\""sv) || !line.contains("\"assistant\""sv))
    return;
  Document in(yyjson_read(line.data(), line.size(), 0), yyjson_doc_free);
  if (!in)
    return;
  auto *entry = yyjson_doc_get_root(in.get());
  if (codex) {
    auto *payload = yyjson_obj_get(entry, "payload");
    auto *limits = yyjson_obj_get(payload, "rate_limits");
    auto *info = yyjson_obj_get(payload, "info");
    auto type = field(entry, "type");
    auto event = field(payload, "type");
    auto pool = field(limits, "limit_id");
    if (!type || type != "event_msg"sv || !event || event != "token_count"sv ||
        !pool || pool != "codex"sv)
      return;
    auto *row = yyjson_mut_arr(doc);
    yyjson_mut_arr_append(rows, row);
    for (auto *value : {yyjson_obj_get(entry, "timestamp"),
                        yyjson_obj_get(info, "total_token_usage"),
                        yyjson_obj_get(info, "last_token_usage"),
                        yyjson_obj_get(limits, "primary"),
                        yyjson_obj_get(limits, "secondary")}) {
      if (value)
        yyjson_mut_arr_append(row, yyjson_val_mut_copy(doc, value));
      else
        yyjson_mut_arr_add_null(doc, row);
    }
    return;
  }
  auto *message = yyjson_obj_get(entry, "message");
  auto *usage = yyjson_obj_get(message, "usage");
  auto type = field(entry, "type");
  auto model = field(message, "model");
  if (!type || type != "assistant"sv || !model || model == "<synthetic>"sv ||
      !yyjson_is_obj(usage))
    return;
  auto *row = yyjson_mut_arr(doc);
  yyjson_mut_arr_append(rows, row);
  for (auto s : {field(message, "id"), model, field(entry, "timestamp"),
                 field(entry, "effort"), field(entry, "requestId")}) {
    if (s)
      yyjson_mut_arr_add_strcpy(doc, row, s);
    else
      yyjson_mut_arr_add_null(doc, row);
  }
  for (auto key : {"input_tokens", "output_tokens", "cache_read_input_tokens",
                   "cache_creation_input_tokens"})
    yyjson_mut_arr_add_real(doc, row,
                            yyjson_get_num(yyjson_obj_get(usage, key)));
}

// A caller may snapshot the file while a stream is writing a line. Commit only
// through the last newline and read the unfinished bytes again on the next
// pass.
int64_t scan(Job &job, yyjson_mut_doc *doc, yyjson_mut_val *rows) {
  std::ifstream input(job.path, std::ios::binary);
  if (!input.seekg(job.start))
    throw std::runtime_error("cannot open transcript");
  std::vector<char> buffer(std::min<int64_t>(1 << 20, job.end - job.start));
  std::string pending;
  int64_t at = job.start, committed = at;
  while (at < job.end) {
    input.read(buffer.data(), std::min<int64_t>(buffer.size(), job.end - at));
    const auto count = input.gcount();
    if (!count)
      throw std::runtime_error("transcript changed during read");
    std::string_view chunk(buffer.data(), count);
    while (true) {
      auto pos = chunk.find('\n');
      if (pos == chunk.npos)
        break;
      if (pending.empty())
        record(doc, rows, chunk.substr(0, pos), job.codex);
      else {
        pending.append(chunk.substr(0, pos));
        record(doc, rows, pending, job.codex);
        pending.clear();
      }
      chunk.remove_prefix(pos + 1);
      committed = at + count - static_cast<int64_t>(chunk.size());
    }
    pending.append(chunk);
    at += count;
  }
  // The effort report historically includes the final line even without a
  // newline.
  if (!pending.empty() && job.tail)
    record(doc, rows, pending, job.codex);
  return committed;
}

template <class Visit> void each(const fs::path &dir, Visit visit) {
  std::error_code ec;
  for (fs::directory_iterator it(dir, ec), end; !ec && it != end;
       it.increment(ec))
    visit(*it);
}

void list(const Job &job, yyjson_mut_doc *doc, yyjson_mut_val *rows) {
  auto add = [&](const fs::directory_entry &entry) {
    std::error_code ec;
    if (entry.path().extension() != ".jsonl" || !entry.is_regular_file(ec))
      return;
    auto modified = entry.last_write_time(ec);
    if (ec)
      return;
    auto ms =
        duration_cast<milliseconds>(
            fs::file_time_type::clock::to_sys(modified).time_since_epoch())
            .count();
    if (ms < job.start)
      return;
    auto size = entry.file_size(ec);
    if (ec)
      return;
    auto *row = yyjson_mut_obj(doc);
    yyjson_mut_arr_append(rows, row);
    yyjson_mut_obj_add_strcpy(doc, row, "file", entry.path().c_str());
    yyjson_mut_obj_add_uint(doc, row, "size", size);
    yyjson_mut_obj_add_sint(doc, row, "mtime", ms);
  };
  each(job.path, [&](const auto &project) {
    each(project.path(), [&](const auto &entry) {
      if (entry.path().extension() == ".jsonl")
        add(entry);
      else if (!entry.path().filename().string().contains('.'))
        each(entry.path() / "subagents", add);
    });
  });
}

void execute(napi_env, void *data) {
  auto &job = *static_cast<Job *>(data);
  try {
    Output doc(yyjson_mut_doc_new(nullptr), yyjson_mut_doc_free);
    if (!doc)
      throw std::bad_alloc();
    auto *root = yyjson_mut_obj(doc.get());
    yyjson_mut_doc_set_root(doc.get(), root);
    auto *rows = yyjson_mut_obj_add_arr(doc.get(), root, "rows");
    if (job.listing)
      list(job, doc.get(), rows);
    else
      yyjson_mut_obj_add_sint(doc.get(), root, "offset",
                              scan(job, doc.get(), rows));
    size_t length{};
    std::unique_ptr<char, decltype(&std::free)> json(
        yyjson_mut_write(doc.get(), 0, &length), std::free);
    if (!json)
      throw std::bad_alloc();
    job.result.assign(json.get(), length);
  } catch (const std::exception &e) {
    job.error = e.what();
  }
}

void complete(napi_env env, napi_status status, void *data) {
  std::unique_ptr<Job> job(static_cast<Job *>(data));
  napi_value value;
  if (status != napi_ok || !job->error.empty() ||
      napi_create_string_utf8(env, job->result.data(), job->result.size(),
                              &value) != napi_ok) {
    napi_create_string_utf8(env, "Native transcript scan failed",
                            NAPI_AUTO_LENGTH, &value);
    napi_reject_deferred(env, job->promise, value);
  } else
    napi_resolve_deferred(env, job->promise, value);
  napi_delete_async_work(env, job->work);
}

template <bool Codex>
napi_value dispatch(napi_env env, napi_callback_info info) {
  size_t argc = 4, len = 0;
  napi_value args[4], promise, name;
  auto job = std::make_unique<Job>();
  job->codex = Codex;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok ||
      argc != 4 ||
      napi_get_value_string_utf8(env, args[0], nullptr, 0, &len) != napi_ok ||
      len > 65536 ||
      napi_get_value_int64(env, args[1], &job->start) != napi_ok ||
      napi_get_value_int64(env, args[2], &job->end) != napi_ok ||
      napi_get_value_bool(env, args[3], &job->tail) != napi_ok ||
      job->start < 0 || (job->end != -1 && job->end < job->start)) {
    napi_throw_type_error(env, nullptr, "Invalid transcript range");
    return nullptr;
  }
  job->listing = job->end == -1;
  job->path.resize(len);
  napi_get_value_string_utf8(env, args[0], job->path.data(), len + 1, &len);
  napi_create_string_utf8(env, "acode.transcripts", NAPI_AUTO_LENGTH, &name);
  if (napi_create_promise(env, &job->promise, &promise) != napi_ok ||
      napi_create_async_work(env, nullptr, name, execute, complete, job.get(),
                             &job->work) != napi_ok ||
      napi_queue_async_work(env, job->work) != napi_ok) {
    if (job->work)
      napi_delete_async_work(env, job->work);
    napi_throw_error(env, nullptr, "Cannot start transcript reader");
    return nullptr;
  }
  job.release();
  return promise;
}

napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "read", NAPI_AUTO_LENGTH, dispatch<false>, nullptr,
                       &fn);
  napi_set_named_property(env, exports, "read", fn);
  napi_create_function(env, "codex", NAPI_AUTO_LENGTH, dispatch<true>, nullptr,
                       &fn);
  napi_set_named_property(env, exports, "codex", fn);
  napi_create_function(env, "timeline", NAPI_AUTO_LENGTH, spend::create,
                       nullptr, &fn);
  napi_set_named_property(env, exports, "timeline", fn);
  return exports;
}
} // namespace
NAPI_MODULE(transcripts, init)
