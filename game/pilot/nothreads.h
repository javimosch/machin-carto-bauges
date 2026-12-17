// wasm has one thread here: the locks Jolt asks of the standard library do nothing.
#pragma once
#include <mutex>
#include <thread>
#include <chrono>
#include <utility>
#include <cstddef>
namespace std {
#if defined(_LIBCPP_HAS_NO_THREADS) || (defined(_LIBCPP_HAS_THREADS) && !_LIBCPP_HAS_THREADS)
struct mutex { void lock() {} void unlock() {} bool try_lock() { return true; } };
struct shared_mutex { void lock() {} void unlock() {} bool try_lock() { return true; }
                      void lock_shared() {} void unlock_shared() {} bool try_lock_shared() { return true; } };
template <class M> struct shared_lock { M *m; explicit shared_lock(M &x) : m(&x) { m->lock_shared(); } ~shared_lock() { m->unlock_shared(); } };
struct thread { struct id { bool operator==(id) const { return true; } bool operator!=(id) const { return false; } };
                static unsigned hardware_concurrency() { return 1; } };
namespace this_thread { inline thread::id get_id() { return {}; } inline void yield() {} template <class D> void sleep_for(const D &) {} }
template <> struct hash<thread::id> { size_t operator()(thread::id) const { return 0; } };
#endif
}
