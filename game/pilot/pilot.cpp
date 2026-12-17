// The jumper's body, for the browser: vacille's engine-free core (private) on Jolt, skinned on the
// ossature-rigged mesh, posed with elan's clips. The Jolt adapter and skin loader are machin-ridgeline's.
// Built by build-pilot.sh into web/pilot.wasm, which is not committed: it contains vacille.
#include <Jolt/Jolt.h>
#include <Jolt/RegisterTypes.h>
#include <Jolt/Core/Factory.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Physics/PhysicsSettings.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/HeightFieldShape.h>
#include <Jolt/Physics/Collision/GroupFilterTable.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseLayerInterfaceTable.h>
#include <Jolt/Physics/Collision/BroadPhase/ObjectVsBroadPhaseLayerFilterTable.h>
#include <Jolt/Physics/Collision/ObjectLayerPairFilterTable.h>
#include <Jolt/Physics/Constraints/SixDOFConstraint.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <string>
#include "character.h"
#include "skeleton.h"
#define PL_PATCH 64
#define PL_CELL 3.0
#define EXPORT(name) __attribute__((export_name(#name)))

using namespace JPH;
using vac::NPART; using vac::NJ;
typedef vac::Vector3 V;
typedef vac::Basis B;
typedef vac::Quaternion Q;
typedef vac::Transform3D T;

namespace {

const float DT = 1.0f / 120, G = 9.81f;
enum { L_GROUND, L_BODY, L_GHOST, L_COUNT };

inline Vec3 j3(const V &v) { return Vec3(v.x, v.y, v.z); }
inline V v3(Vec3Arg v) { return V(v.GetX(), v.GetY(), v.GetZ()); }
inline Quat jq(const Q &q) { return Quat(q.x, q.y, q.z, q.w).Normalized(); }

// ---- vac::World on Jolt
struct JoltWorld : vac::World {
    PhysicsSystem sys;
    TempAllocatorImpl *temp = nullptr;
    JobSystemSingleThreaded *jobs = nullptr;
    BroadPhaseLayerInterfaceTable *bp = nullptr;
    ObjectLayerPairFilterTable *pairs = nullptr;
    ObjectVsBroadPhaseLayerFilterTable *vsbp = nullptr;
    Ref<GroupFilterTable> self = new GroupFilterTable(NPART);
    BodyID body[NPART], ground;
    Ref<SixDOFConstraint> motor[NJ];
    float mass[NPART] = {}, total = 0;

    void start() {
        temp = new TempAllocatorImpl(8 * 1024 * 1024);
        jobs = new JobSystemSingleThreaded(cMaxPhysicsJobs);
        bp = new BroadPhaseLayerInterfaceTable(L_COUNT, L_COUNT);
        pairs = new ObjectLayerPairFilterTable(L_COUNT);
        for (int l = 0; l < L_COUNT; l++) bp->MapObjectToBroadPhaseLayer(l, BroadPhaseLayer((uint8)l));
        pairs->EnableCollision(L_BODY, L_BODY);
        pairs->EnableCollision(L_BODY, L_GROUND);
        vsbp = new ObjectVsBroadPhaseLayerFilterTable(*bp, L_COUNT, *pairs, L_COUNT);
        sys.Init(64, 0, 512, 256, *bp, *vsbp, *pairs);
        PhysicsSettings s = sys.GetPhysicsSettings();
        s.mNumVelocitySteps = 16; s.mNumPositionSteps = 4;   // vacille's project settings
        sys.SetPhysicsSettings(s);
        sys.SetGravity(Vec3(0, -G, 0));
    }
    BodyInterface &bi() { return sys.GetBodyInterface(); }
    const BodyInterface &bi() const { return const_cast<PhysicsSystem &>(sys).GetBodyInterface(); }

    void add_body(const vac::BodySpec &s) override {
        RefConst<Shape> shape;
        if (s.shape == vac::BOX) shape = new BoxShape(j3(s.size) * 0.5f, 0.01f);
        else if (s.shape == vac::CAPSULE) shape = new CapsuleShape(max(0.005f, s.size.y * 0.5f - s.size.x), s.size.x);
        else shape = new SphereShape(s.size.x);
        BodyCreationSettings c(shape, RVec3(j3(s.position)), Quat::sIdentity(), EMotionType::Dynamic, L_BODY);
        c.mOverrideMassProperties = EOverrideMassProperties::MassAndInertiaProvided;
        c.mMassPropertiesOverride.mMass = s.mass;
        c.mMassPropertiesOverride.mInertia = Mat44::sScale(j3(s.inertia));
        c.mFriction = 1.0f; c.mAngularDamping = 0.05f; c.mLinearDamping = 0.0f;
        c.mAllowSleeping = false;
        c.mMotionQuality = EMotionQuality::LinearCast;       // he arrives fast
        c.mCollisionGroup = CollisionGroup(self, 0, s.part);
        body[s.part] = bi().CreateAndAddBody(c, EActivation::Activate);
        mass[s.part] = s.mass; total += s.mass;
    }
    void add_joint(const vac::JointSpec &s) override {
        SixDOFConstraintSettings c;
        c.mSpace = EConstraintSpace::WorldSpace;
        c.mPosition1 = c.mPosition2 = RVec3(j3(s.anchor));
        c.mAxisX1 = c.mAxisX2 = Vec3::sAxisX();
        c.mAxisY1 = c.mAxisY2 = Vec3::sAxisY();
        c.mSwingType = ESwingType::Pyramid;                   // vacille's limits are lopsided
        typedef SixDOFConstraintSettings::EAxis A;
        c.MakeFixedAxis(A::TranslationX); c.MakeFixedAxis(A::TranslationY); c.MakeFixedAxis(A::TranslationZ);
        // vacille's angles are right-handed, as Jolt's are (the Godot adapter negates for Godot, not for Jolt)
        c.SetLimitedAxis(A::RotationX, s.lower.x, s.upper.x);
        c.SetLimitedAxis(A::RotationY, s.lower.y, s.upper.y);
        c.SetLimitedAxis(A::RotationZ, s.lower.z, s.upper.z);
        const BodyLockInterfaceNoLock &locks = sys.GetBodyLockInterfaceNoLock();
        Body *a = locks.TryGetBody(body[s.parent]), *b = locks.TryGetBody(body[s.child]);
        SixDOFConstraint *k = static_cast<SixDOFConstraint *>(c.Create(*a, *b));
        sys.AddConstraint(k);
        motor[s.joint] = k;
    }
    void ignore(int a, int b) override { self->DisableCollision(a, b); }

    T transform(int i) const override {
        RVec3 p; Quat q; bi().GetPositionAndRotation(body[i], p, q);
        return T(B(Q(q.GetX(), q.GetY(), q.GetZ(), q.GetW())), v3(Vec3(p)));
    }
    void set_transform(int i, const T &t) override {
        Q q = t.basis.orthonormalized().get_quaternion();
        bi().SetPositionAndRotation(body[i], RVec3(j3(t.origin)), jq(q), EActivation::Activate);
    }
    V linear_velocity(int i) const override { return v3(bi().GetLinearVelocity(body[i])); }
    V angular_velocity(int i) const override { return v3(bi().GetAngularVelocity(body[i])); }
    void set_linear_velocity(int i, const V &v) override { if (bi().GetMotionType(body[i]) != EMotionType::Static) bi().SetLinearVelocity(body[i], j3(v)); }
    void set_angular_velocity(int i, const V &v) override { bi().SetAngularVelocity(body[i], j3(v)); }
    void impulse(int i, const V &j, const V &off) override { bi().AddImpulse(body[i], j3(j), bi().GetCenterOfMassPosition(body[i]) + j3(off)); }
    void central_impulse(int i, const V &j) override { bi().AddImpulse(body[i], j3(j)); }
    void freeze(int i, bool f) override { bi().SetMotionType(body[i], f ? EMotionType::Kinematic : EMotionType::Dynamic, EActivation::Activate); }
    void present(int i, bool there) override { bi().SetObjectLayer(body[i], there ? L_BODY : L_GHOST); }
    void drive(int n, const Q &target, float k, float c) override {
        typedef SixDOFConstraintSettings::EAxis A;
        SixDOFConstraint *m = motor[n];
        for (A a : { A::RotationX, A::RotationY, A::RotationZ }) {
            SpringSettings &s = m->GetMotorSettings(a).mSpringSettings;
            s.mMode = ESpringMode::StiffnessAndDamping;
            s.mStiffness = max(k, 0.001f); s.mDamping = c;    // 0 stiffness would make Jolt's motor rigid
            m->SetMotorState(a, EMotorState::Position);
        }
        m->SetTargetOrientationCS(jq(target));
    }
    void event(vac::Event, const char *, const V &) override {}

    void set_ground(const float *h, float cx, float cz) {
        if (!ground.IsInvalid()) { bi().RemoveBody(ground); bi().DestroyBody(ground); }
        float half = (PL_PATCH - 1) * (float)PL_CELL * 0.5f;
        HeightFieldShapeSettings s(h, Vec3(cx - half, 0, cz - half), Vec3((float)PL_CELL, 1, (float)PL_CELL), PL_PATCH);
        s.mBlockSize = 2;
        ShapeSettings::ShapeResult r = s.Create();
        if (r.HasError()) { fprintf(stderr, "pilot: ground: %s\n", r.GetError().c_str()); exit(1); }
        BodyCreationSettings c(r.Get(), RVec3::sZero(), Quat::sIdentity(), EMotionType::Static, L_GROUND);
        c.mFriction = 1.0f;
        ground = bi().CreateAndAddBody(c, EActivation::DontActivate);
    }
};

// ---- the skinned mesh and its clips
struct Vert { float p[3], n[3], c[3]; unsigned char j[4]; float w[4]; };
struct Key { V t; Q q; };
struct Clip { std::string name; int frames; float fps; std::vector<Key> keys; };
struct Model {
    std::vector<vac::Bone> bones;
    std::vector<Key> rest;
    std::vector<T> unrest;
    std::vector<Vert> verts;
    std::vector<Clip> clips;

    void load(const unsigned char *data, size_t size) {
        char magic[4]; unsigned head[3];
        size_t at = 0;
        auto need = [&](void *p, size_t n) { if (at + n > size) { fprintf(stderr, "pilot: short skin\n"); exit(1); } memcpy(p, data + at, n); at += n; };
        need(magic, 4); need(head, 12);
        std::vector<T> global(head[0]);
        for (unsigned i = 0; i < head[0]; i++) {
            char name[33] = {}; int parent; float v[7];
            need(name, 32); need(&parent, 4); need(v, 28);
            Key k{ V(v[0], v[1], v[2]), Q(v[3], v[4], v[5], v[6]) };
            T local(B(k.q), k.t);
            global[i] = parent < 0 ? local : global[parent] * local;
            rest.push_back(k);
            bones.push_back({ name, parent, global[i] });
            unrest.push_back(global[i].affine_inverse());
        }
        verts.resize(head[1]);
        for (Vert &v : verts) { need(v.p, 36); need(v.j, 4); need(v.w, 16); }
        for (unsigned c = 0; c < head[2]; c++) {
            char name[17] = {}; Clip clip;
            need(name, 16); need(&clip.frames, 4); need(&clip.fps, 4);
            clip.name = name;
            for (int k = 0; k < clip.frames * (int)head[0]; k++) {
                float v[7]; need(v, 28);
                clip.keys.push_back({ V(v[0], v[1], v[2]), Q(v[3], v[4], v[5], v[6]) });
            }
            clips.push_back(clip);
        }
    }
    const Clip &clip(const char *name) const {
        for (const Clip &c : clips) if (c.name == name) return c;
        fprintf(stderr, "pilot: no clip %s\n", name); exit(1);
    }
    std::vector<T> pose_rest() const {
        std::vector<T> l;
        for (const Key &k : rest) l.push_back(T(B(k.q), k.t));
        return l;
    }
    std::vector<T> sample(const Clip &c, float time) const {
        float at = CLAMP(time * c.fps, 0.0f, (float)(c.frames - 1));
        int a = (int)at, b = a + 1 < c.frames ? a + 1 : a;
        std::vector<T> l;
        for (size_t i = 0; i < bones.size(); i++) {
            const Key &x = c.keys[a * bones.size() + i], &y = c.keys[b * bones.size() + i];
            l.push_back(T(B(x.q.slerp(y.q, at - a)), x.t.lerp(y.t, at - a)));
        }
        return l;
    }
    std::vector<T> globals(const std::vector<T> &local) const {
        std::vector<T> g(local.size());
        for (size_t i = 0; i < local.size(); i++) g[i] = bones[i].parent < 0 ? local[i] : g[bones[i].parent] * local[i];
        return g;
    }
    int find(const char *name) const {
        for (size_t i = 0; i < bones.size(); i++) if (bones[i].name == name) return (int)i;
        return -1;
    }
};


enum { PL_NONE, PL_FREE, PL_WING, PL_DOWN, PL_RISE, PL_UP, PL_DEAD };

// The jumper. In the air the game flies him (machin) and he is posed from elan's clips; on a hard
// arrival vacille has him: ragdoll, reaction, get-up.
struct Pilot {
    JoltWorld world;
    vac::Character man;
    vac::Skin skin;
    Model model;
    float ox = 0, oz = 0;           // the physics runs near him, for single precision
    int phase = PL_NONE;
    bool ragdoll = false;
    float acc = 0, clip_t = 0, gait = 0, turn = 0, walk = 0, moving = 0, heading = 0;
    float blend = 0, blend_len = 0.6f;
    bool sit_want = false;          // meditating: the idle pose is the cross-legged one
    float sit_k = 0;                // 0 standing .. 1 seated, eased
    float wing_open = 0, wing_bank = 0, brake_l = 0, brake_r = 0;
    V com, vel;
    float heights[PL_PATCH * PL_PATCH], pcx = 0, pcz = 0;
    bool have_ground = false;
    std::vector<T> local, from;
    T place, from_place;
    std::vector<float> mesh, lines;
    const char *rise_name = "back";

    float h(float x, float z) const {
        float half = (PL_PATCH - 1) * (float)PL_CELL * 0.5f;
        float fx = CLAMP((x - pcx + half) / (float)PL_CELL, 0.0f, PL_PATCH - 1.001f);
        float fz = CLAMP((z - pcz + half) / (float)PL_CELL, 0.0f, PL_PATCH - 1.001f);
        int i = (int)fx, k = (int)fz; fx -= i; fz -= k;
        const float *p = heights + k * PL_PATCH + i;
        return (p[0] * (1 - fx) + p[1] * fx) * (1 - fz) + (p[PL_PATCH] * (1 - fx) + p[PL_PATCH + 1] * fx) * fz;
    }
    V ahead() const { return V(sinf(heading), 0, cosf(heading)); }
    void start_blend(float seconds) { from = local; from_place = place; blend = 0; blend_len = seconds; }
    void settle(const std::vector<T> &want, const T &where, float dt) {
        blend = MIN(blend + dt, blend_len);
        float w = blend_len > 0 ? blend / blend_len : 1;
        if (w >= 1 || from.size() != want.size()) { local = want; place = where; return; }
        std::vector<T> out = want;
        for (size_t i = 0; i < out.size(); i++) {
            T a = from[i], b = want[i];
            if (model.bones[i].parent < 0) { a = from_place * a; b = where * b; }
            out[i] = T(B(a.basis.get_quaternion().slerp(b.basis.get_quaternion(), w)), a.origin.lerp(b.origin, w));
        }
        for (size_t i = 0; i < out.size(); i++)
            if (model.bones[i].parent < 0) out[i] = where.affine_inverse() * out[i];
        local = out; place = where;
    }
    T seat(const std::vector<T> &pose, const B &basis, const V &pelvis) {
        T where(basis, V());
        V hips = model.globals(pose)[skin.bone[vac::PELVIS]].origin;
        where.origin = pelvis - basis.xform(hips);
        return where;
    }
    std::vector<T> still(const char *name) const { return model.sample(model.clip(name), 99); }
    void mix(std::vector<T> &a, const std::vector<T> &b, float w, const char *only = nullptr) const {
        for (size_t i = 0; i < a.size(); i++) {
            if (only && model.bones[i].name.rfind(only, 0) != 0) continue;
            a[i] = T(B(a[i].basis.get_quaternion().slerp(b[i].basis.get_quaternion(), w)), a[i].origin.lerp(b[i].origin, w));
        }
    }

    // mode PL_FREE: a = tracking 0..1, b = head down 0..1, c = turning -1..1
    // mode PL_WING: a = left brake 0..1, b = right brake 0..1, c unused
    void fly(int mode, V pelvis, float yaw, float pitch, float roll, float a, float b, float c, float open, float dt) {
        if (ragdoll) { man.release(); ragdoll = false; }
        if (mode != phase) start_blend(phase == PL_NONE ? 0.0f : 0.8f);
        phase = mode;
        com = pelvis; heading = yaw; wing_open = open; wing_bank = roll;
        std::vector<T> want;
        B face = B(V(0, 1, 0), yaw);
        if (mode == PL_FREE) {
            want = still("arch");
            mix(want, still("track"), a);
            mix(want, still("dive"), b);
            if (c < 0) mix(want, still("turnl"), MIN(-c, 1.0f)); else mix(want, still("turnr"), MIN(c, 1.0f));
            // laid on the air: belly down, tipped head low when tracking, straight down when diving
            face = face * B(V(1, 0, 0), 1.5708f + 0.18f * a + 1.25f * b + pitch) * B(V(0, 0, 1), roll);
        } else {
            brake_l = a; brake_r = b;
            want = still("glide");
            std::vector<T> pulled = still("brake");
            mix(want, pulled, a, "Left");
            mix(want, pulled, b, "Right");
            face = face * B(V(1, 0, 0), pitch) * B(V(0, 0, 1), roll);
        }
        settle(want, seat(want, face, com), dt);
    }

    // vacille takes him, as he is posed now
    void crash(V velocity, float dt_health) {
        std::vector<T> g = model.globals(local);
        T posed[NPART], out[NPART];
        for (int i = 0; i < NPART; i++) posed[i] = g[skin.bone[i]];
        skin.pose(place, posed, out);
        man.release(); man.revive(); man.release();
        man.set_ground_height(h(com.x, com.z));
        man.take_over(out, out[vac::PELVIS].origin, atan2f(-sinf(heading), -cosf(heading)), velocity, B(V(0, 1, 0), heading).xform(V(1.2f, 0, 0.3f)));
        ragdoll = true; phase = PL_DOWN; wing_open = 0;
        if (dt_health > 0) {
            man.damage(MIN(dt_health, 100.0f));
            float lame = CLAMP(dt_health / 80.0f, 0.0f, 0.9f);
            man.hit(vac::SHIN_L, V(), V(), lame, 0, lame * 0.6f, 1);
            man.hit(vac::SHIN_R, V(), V(), lame * 0.7f, 0, lame * 0.3f, 1);
        }
    }
    void stand(float x, float y, float z, float yaw) {
        if (ragdoll) { man.release(); ragdoll = false; }
        start_blend(0.5f);
        com = V(x, y, z); heading = yaw; phase = PL_UP; moving = 0; wing_open = 0; sit_want = false; sit_k = 0;
    }

    void draw_ragdoll(float dt) {
        T parts[NPART];
        for (int i = 0; i < NPART; i++) parts[i] = world.transform(i);
        skin.hold(parts);
        std::vector<T> want = model.pose_rest();
        skin.apply(1.0f, T(), want);
        settle(want, T(), dt);
    }
    void down_tick() {
        float floor_y = h(world.transform(vac::PELVIS).origin.x, world.transform(vac::PELVIS).origin.z);
        man.set_ground_height(floor_y);
        man.tick(DT);
        world.sys.Update(DT, 1, world.temp, world.jobs);
        com = world.transform(vac::PELVIS).origin;
        vac::Status s = man.status();
        draw_ragdoll(DT);
        if (s.dead) phase = PL_DEAD;
        else if (s.ready_to_rise && !s.out && s.health >= 25) begin_rise(s);
    }
    void begin_rise(const vac::Status &s) {
        B face(V(0, 1, 0), s.rise_yaw + (float)Math_PI);
        heading = s.rise_yaw + (float)Math_PI;
        const Clip &c = model.clip(s.prone ? "front" : "back");
        V hips = model.sample(c, 0)[0].origin, at = world.transform(vac::PELVIS).origin;
        V off = face.xform(V(hips.x, 0, hips.z));
        T here(face, V(at.x - off.x, h(at.x, at.z), at.z - off.z));
        T parts[NPART];
        for (int i = 0; i < NPART; i++) parts[i] = world.transform(i);
        skin.hold(parts);
        std::vector<T> down = model.pose_rest();
        skin.apply(1.0f, here, down);
        local = down; place = here; start_blend(0.6f);
        man.release(); ragdoll = false;
        phase = PL_RISE; clip_t = 0;
        rise_name = s.prone ? "front" : "back";
    }
    void rise_tick() {
        clip_t += DT;
        const Clip &c = model.clip(rise_name);
        std::vector<T> want = model.sample(c, clip_t);
        T here = place;
        settle(want, here, DT);
        V hips = here.xform(want[0].origin);
        com = V(hips.x, h(hips.x, hips.z), hips.z);
        if (clip_t > (c.frames - 1) / c.fps + 0.2f) { phase = PL_UP; moving = 0; start_blend(0.4f); }
    }
    // on foot: the walk cycle is advanced by the ground covered, so the feet do not skate
    void foot_tick() {
        const Clip &c = model.clip("walk");
        float len = (c.frames - 1) / c.fps;
        V a = c.keys[0].t, b = c.keys[(c.frames - 1) * model.bones.size()].t;
        float stride = MAX((V(b.x, 0, b.z) - V(a.x, 0, a.z)).length(), 0.1f);
        if (sit_want && (fabsf(walk) > 0.01f || fabsf(turn) > 0.01f)) sit_want = false;   // any step stands him up
        sit_k = CLAMP(sit_k + (sit_want ? 1.0f : -1.0f) * DT / 1.1f, 0.0f, 1.0f);
        float k = sit_k * sit_k * (3.0f - 2.0f * sit_k);
        heading -= (k > 0 ? 0.0f : turn) * 2.2f * DT;
        float want = (k > 0 ? 0.0f : walk < 0 ? walk * 0.8f : walk > 1 ? 3.6f : walk * 1.5f) * (man.status().health < 60 ? 0.55f : 1.0f);
        moving += CLAMP(want - moving, -6.0f * DT, 6.0f * DT);
        V next = V(com.x, 0, com.z) + ahead() * (moving * DT);
        if (h(next.x, next.z) - h(com.x, com.z) < 0.9f * fabsf(moving) * DT + 0.001f) { com.x = next.x; com.z = next.z; }
        else moving = 0;
        com.y = h(com.x, com.z);
        gait += moving * DT / stride * len;
        gait = fmodf(gait + len * 8, len);
        std::vector<T> step = model.sample(c, gait);
        for (size_t i = 0; i < step.size(); i++)
            if (model.bones[i].parent < 0) { step[i].origin.x = 0; step[i].origin.z = 0; }
        std::vector<T> idle = still("wave");
        if (k > 0) mix(idle, still("sit"), k);
        float w = CLAMP(fabsf(moving) / 1.2f, 0.0f, 1.0f);
        for (size_t i = 0; i < step.size(); i++) {
            V o = step[i].origin;
            if (model.bones[i].parent < 0) o = V(0, vac::Math::lerp(idle[i].origin.y, step[i].origin.y, w), 0);
            step[i] = T(B(idle[i].basis.get_quaternion().slerp(step[i].basis.get_quaternion(), w)), o);
        }
        settle(step, T(B(V(0, 1, 0), heading), V(com.x, com.y, com.z)), DT);
    }
    void tick() {
        if (ragdoll) down_tick();
        else if (phase == PL_UP) foot_tick();
        else if (phase == PL_RISE) rise_tick();
    }

    void vertex(V p, V n, const float *c) {
        const float v[9] = { p.x, p.y, p.z, n.x, n.y, n.z, c[0], c[1], c[2] };
        mesh.insert(mesh.end(), v, v + 9);
    }
    void line(V a, V b) { const float l[6] = { a.x, a.y, a.z, b.x, b.y, b.z }; lines.insert(lines.end(), l, l + 6); }
    void build_mesh() {
        mesh.clear(); lines.clear();
        if (phase == PL_NONE || local.empty()) return;
        std::vector<T> g = model.globals(local);
        for (size_t i = 0; i < g.size(); i++) g[i] = place * g[i] * model.unrest[i];
        for (const Vert &v : model.verts) {
            V p, n, at(v.p[0], v.p[1], v.p[2]), nor(v.n[0], v.n[1], v.n[2]);
            for (int k = 0; k < 4; k++) if (v.w[k] > 0) {
                p += g[v.j[k]].xform(at) * v.w[k];
                n += g[v.j[k]].basis.xform(nor) * v.w[k];
            }
            vertex(p, n.normalized(), v.c);
        }
        if (phase == PL_WING && wing_open > 0.02f) wing();
    }
    // the paraglider: an arc of cells above him, banked with him, its trailing edge pulled down by the brakes
    void wing() {
        B turn_(V(0, 1, 0), heading);
        V f = turn_.xform(V(0, 0, 1)), s = turn_.xform(V(1, 0, 0));
        B roll(f, wing_bank);
        V up = roll.xform(V(0, 1, 0)), side = roll.xform(s);
        V chest = com + V(0, 0.35f, 0);
        const int N = 24;
        float R = 6.6f, spread = 0.15f + 0.85f * wing_open;
        auto at = [&](int i, int k) {            // k: 0 leading edge, 1 top of the camber, 2 trailing edge
            float u = (float)i / N * 2 - 1;      // -1 left tip .. +1 right tip
            float a = u * 0.92f * spread;
            float chord = 2.5f * (1 - 0.55f * u * u);
            V c = chest + side * (-sinf(a) * R) + up * (cosf(a) * R * (0.55f + 0.45f * wing_open));
            float fwd = k == 0 ? 0.45f : k == 1 ? 0.12f : -0.55f;
            float lift = k == 1 ? 0.28f : 0.0f;
            if (k == 2) lift -= (u > 0 ? brake_r : brake_l) * MAX(0.0f, fabsf(u) - 0.15f) * 0.8f;
            return c + f * (fwd * chord) + up * lift;
        };
        const float c1[3] = { 0.90f, 0.10f, 0.05f }, c2[3] = { 0.96f, 0.62f, 0.02f }, c3[3] = { 0.95f, 0.95f, 0.97f };
        for (int i = 0; i < N; i++) {
            const float *col = (i < 3 || i >= N - 3) ? c3 : (i / 2) % 2 ? c1 : c2;
            for (int k = 0; k < 2; k++) {
                V a = at(i, k), b = at(i + 1, k), c = at(i, k + 1), d = at(i + 1, k + 1);
                V n = (b - a).cross(c - a).normalized();
                if (n.dot(up) < 0) n = -n;
                for (V p : { a, b, c, b, d, c }) vertex(p, n, col);
            }
        }
        for (int i = 1; i < N; i += 2) {
            V hand = chest + side * (i < N / 2 ? 0.22f : -0.22f);
            line(hand, at(i, 0)); line(hand, at(i, 2));
        }
    }
};

Pilot *P = nullptr;

}  // namespace

extern "C" {

EXPORT(pl_alloc) void *pl_alloc(int n) { return malloc(n); }
EXPORT(pl_init) void pl_init(const unsigned char *skin, int size) {
    RegisterDefaultAllocator();
    Factory::sInstance = new Factory();
    RegisterTypes();
    P = new Pilot();
    P->model.load(skin, size);
    std::vector<std::string> missing = P->skin.setup(P->model.bones, B(), nullptr, true);
    if (!missing.empty()) { fprintf(stderr, "pilot: vacille finds no bone for %s\n", missing[0].c_str()); exit(1); }
    P->world.start();
    P->man.rig = P->skin.rig;
    P->man.gaits = false; P->man.flees = false; P->man.getup = false; P->man.tidy = false;
    P->man.persist = false; P->man.start_active = false;
    P->man.set_ground_height(0);
    P->man.create(&P->world, V(0, 0, 0));
}
// a new jump, around this point of the map
EXPORT(pl_reset) void pl_reset(double x, double z) {
    Pilot &p = *P;
    if (p.ragdoll) p.man.release();
    p.man.revive(); p.man.release();
    p.ox = (float)x; p.oz = (float)z; p.phase = PL_NONE; p.ragdoll = false; p.have_ground = false; p.acc = 0; p.local.clear();
}
EXPORT(pl_fly) void pl_fly(int mode, double x, double y, double z, double yaw, double pitch, double roll,
                           double a, double b, double c, double open, double dt) {
    P->fly(mode, V((float)(x - P->ox), (float)y, (float)(z - P->oz)), (float)yaw, (float)pitch, (float)roll,
           (float)a, (float)b, (float)c, (float)open, (float)dt);
}
EXPORT(pl_crash) void pl_crash(double vx, double vy, double vz, double damage) { P->crash(V((float)vx, (float)vy, (float)vz), (float)damage); }
EXPORT(pl_stand) void pl_stand(double x, double y, double z, double yaw) { P->stand((float)(x - P->ox), (float)y, (float)(z - P->oz), (float)yaw); }
EXPORT(pl_patch_wanted) int pl_patch_wanted(void) {
    if (P->phase == PL_NONE) return 0;
    if (P->have_ground && fabsf(P->com.x - P->pcx) < 45 && fabsf(P->com.z - P->pcz) < 45) return 0;
    P->pcx = P->com.x; P->pcz = P->com.z;
    return 1;
}
EXPORT(pl_patch_cx) double pl_patch_cx(void) { return P->pcx + P->ox; }
EXPORT(pl_patch_cz) double pl_patch_cz(void) { return P->pcz + P->oz; }
EXPORT(pl_patch_height) void pl_patch_height(int k, double h) { if (k >= 0 && k < PL_PATCH * PL_PATCH) P->heights[k] = (float)h; }
EXPORT(pl_patch_apply) void pl_patch_apply(void) { P->world.set_ground(P->heights, P->pcx, P->pcz); P->have_ground = true; }
EXPORT(pl_step) void pl_step(double dt, double turn, double walk) {
    Pilot &p = *P;
    if (p.phase == PL_NONE || !p.have_ground) return;
    p.turn = (float)turn; p.walk = (float)walk;
    p.acc += MIN((float)dt, 0.1f);
    while (p.acc >= DT) { p.acc -= DT; p.tick(); }
}
EXPORT(pl_phase) int pl_phase(void) { return P->phase; }
EXPORT(pl_sit) void pl_sit(int on) { if (P->phase == PL_UP) P->sit_want = on != 0; }
EXPORT(pl_sitting) double pl_sitting(void) { float k = P->sit_k; return k * k * (3.0f - 2.0f * k); }
EXPORT(pl_x) double pl_x(void) { return P->com.x + P->ox; }
EXPORT(pl_y) double pl_y(void) { return P->com.y; }
EXPORT(pl_z) double pl_z(void) { return P->com.z + P->oz; }
EXPORT(pl_heading) double pl_heading(void) { return P->heading; }
EXPORT(pl_health) double pl_health(void) { return P->man.status().health; }
EXPORT(pl_mesh) const float *pl_mesh(int *vertices) { P->build_mesh(); *vertices = (int)P->mesh.size() / 9; return P->mesh.data(); }
EXPORT(pl_lines) const float *pl_lines(int *segments) { *segments = (int)P->lines.size() / 6; return P->lines.data(); }
EXPORT(pl_ox) double pl_ox(void) { return P->ox; }
EXPORT(pl_oz) double pl_oz(void) { return P->oz; }
}
