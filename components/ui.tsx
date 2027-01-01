import type { ReactNode } from "react";
import Logo from "@/components/Logo";

// Loading, empty and error states shared by every screen, so nothing is ever plain "Loading..." text.
export const Skeleton = ({ w = "100%", h = 16, r = 8 }: { w?: number | string; h?: number; r?: number }) =>
  <span className="skel" style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />;

// Per-page skeletons: each one mirrors its real page's layout (same grids and
// breakpoints, phone stacked / desktop columns) so nothing jumps when data
// lands, and no fixed text pretends to be loaded data while the backend wakes.
const Bar = Skeleton;
function HeaderSkeleton({ back = false, pill = false }: { back?: boolean; pill?: boolean }) {
  return (
    <header className="app" aria-hidden="true"><div className="appinner">
      {back && <span className="back"><Bar w={22} h={22} r={6} /></span>}
      <span className="brand"><Logo size={30} /><Bar w="min(180px,42vw)" h={20} /></span>
      {pill ? <Bar w={110} h={34} r={999} /> : <Bar w={44} h={44} r={999} />}
    </div></header>
  );
}
const PageHeadSkeleton = () => (
  <div className="pagehead" aria-hidden="true"><Bar w={150} h={12} /><Bar w="min(300px,70%)" h={38} /><Bar w="min(560px,92%)" h={16} /><Bar w="min(430px,78%)" h={16} /></div>
);
const TabsSkeleton = () => (
  <div className="tabs" aria-hidden="true"><Bar w={110} h={40} r={999} /><Bar w={90} h={40} r={999} /></div>
);
const FieldSkeleton = ({ wide = false }: { wide?: boolean }) => (
  <div className="field" aria-hidden="true"><Bar w={wide ? 170 : 120} h={12} /><Bar h={52} r={12} /></div>
);
const ChipsSkeleton = ({ n = 4 }: { n?: number }) => (
  <span className="chips static" aria-hidden="true">{Array.from({ length: n }, (_, i) => <Bar key={i} w={92 + (i % 3) * 26} h={30} r={999} />)}</span>
);
const LayoutCardSkeleton = () => (
  <div className="item static" aria-hidden="true">
    <span className="rowhead"><Bar w="52%" h={22} /><Bar w={18} h={26} /></span>
    <Bar w="68%" h={15} /><ChipsSkeleton />
  </div>
);

export function DashboardSkeleton() {
  return (<>
    <HeaderSkeleton />
    <main role="status" aria-busy="true" aria-label="Loading layouts" data-skeleton="dashboard">
      <PageHeadSkeleton />
      <section className="stats" aria-hidden="true">{[0,1,2].map(i => <div key={i} className="stat"><Bar w={70} h={30} /><Bar w={90} h={12} /></div>)}</section>
      <section className="toolbar" aria-hidden="true"><Bar h={52} r={12} /><Bar w="100%" h={52} r={12} /></section>
      <div className="sectionhead" aria-hidden="true"><Bar w={150} h={24} /><Bar w={130} h={24} r={999} /></div>
      <section className="list cards">{[0,1,2,3].map(i => <LayoutCardSkeleton key={i} />)}</section>
    </main>
  </>);
}

export function AdminLayoutsSkeleton() {
  return (<>
    <HeaderSkeleton back />
    <main role="status" aria-busy="true" aria-label="Loading manage layouts" data-skeleton="admin-layouts">
      <PageHeadSkeleton /><TabsSkeleton />
      <section className="card form" aria-hidden="true">
        <div className="stephead"><Bar w={34} h={34} r={999} /><Bar w="min(320px,72%)" h={26} /></div>
        <div className="dropzone skel-drop"><Bar w="88%" h={16} /><Bar w="72%" h={16} /><Bar w="min(340px,90%)" h={52} r={12} /><Bar w={170} h={14} /></div>
      </section>
      <section className="list">
        <div className="sectionhead" aria-hidden="true"><Bar w={170} h={24} /><Bar w={150} h={24} r={999} /></div>
        {[0,1].map(i => (
          <div key={i} className="item static" aria-hidden="true">
            <span className="rowhead"><Bar w="46%" h={22} /><Bar w={110} h={26} r={999} /></span>
            <Bar w="62%" h={15} /><ChipsSkeleton n={5} />
            <span className="actions"><Bar w={90} h={44} r={10} /><Bar w={100} h={44} r={10} /><span className="spacer" /><Bar w={90} h={44} r={10} /></span>
            <Bar w="100%" h={48} r={10} />
          </div>
        ))}
      </section>
    </main>
  </>);
}

export function AdminUsersSkeleton() {
  return (<>
    <HeaderSkeleton back />
    <main role="status" aria-busy="true" aria-label="Loading users" data-skeleton="admin-users">
      <PageHeadSkeleton /><TabsSkeleton />
      <section className="card form" aria-hidden="true">
        <div className="cardhead"><Bar w={160} h={26} /><Bar w="min(430px,88%)" h={15} /></div>
        <FieldSkeleton /><FieldSkeleton wide />
        <div className="row"><FieldSkeleton /><FieldSkeleton wide /></div>
        <Bar w={190} h={52} r={12} />
      </section>
      <section className="list cards">
        <div className="sectionhead spanall" aria-hidden="true"><Bar w={120} h={24} /><Bar w={190} h={24} r={999} /></div>
        {[0,1,2,3].map(i => (
          <div key={i} className="item static" aria-hidden="true">
            <span className="person"><Bar w={52} h={52} r={999} /><span className="who2"><Bar w="58%" h={20} /><Bar w="42%" h={14} /></span></span>
            <span className="statusline"><Bar w={120} h={28} r={999} /><Bar w={12} h={12} r={999} /><Bar w="44%" h={14} /></span>
            <span className="actions"><Bar w={84} h={44} r={10} /><Bar w={150} h={44} r={10} /><Bar w={120} h={44} r={10} /></span>
          </div>
        ))}
      </section>
    </main>
  </>);
}

export function AccountSkeleton() {
  return (<>
    <HeaderSkeleton back />
    <main className="narrow" role="status" aria-busy="true" aria-label="Loading account" data-skeleton="account">
      <PageHeadSkeleton />
      <section className="card" aria-hidden="true">
        <span className="person"><Bar w={52} h={52} r={999} /><span className="who2"><Bar w="52%" h={20} /><Bar w="36%" h={14} /></span><Bar w={130} h={28} r={999} /></span>
      </section>
      <section className="card form" aria-hidden="true">
        <div className="cardhead"><Bar w={210} h={26} /><Bar w="88%" h={15} /></div>
        <FieldSkeleton wide /><FieldSkeleton wide /><FieldSkeleton wide />
        <Bar w={210} h={52} r={12} />
      </section>
    </main>
  </>);
}

export function LoginSkeleton() {
  return (
    <main className="auth" role="status" aria-busy="true" aria-label="Loading sign in" data-skeleton="login">
      <div className="authcard" aria-hidden="true">
        <div className="authbrand"><div className="logo"><Logo size={64} /></div><Bar w={130} h={30} /></div>
        <div className="skel-center"><Bar w={170} h={34} /></div>
        <FieldSkeleton /><FieldSkeleton />
        <Bar h={54} r={12} />
      </div>
    </main>
  );
}

// Map-first locate shape: slim header, tall map, guidance card over its bottom
// edge on phone; guidance panel left + large map right on desktop (same grid
// classes as the real screen, so the breakpoint behaviour matches exactly).
export function LocateSkeleton(_props: { title?: string } = {}) { void _props; // title bar is a skeleton shape, not fixed text
  return (<>
    <HeaderSkeleton back pill />
    <main className="locate mapfirst" role="status" aria-busy="true" aria-label="Loading layout" data-skeleton="locate">
      <div className="locate-stage">
        <section className="card plan" aria-hidden="true">
          <div className="planbar"><Bar w={52} h={14} /><Bar w={120} h={24} r={999} /></div>
          <div className="map skel-map" />
          <Bar w="min(420px,90%)" h={14} />
        </section>
        <section className="card hero" aria-hidden="true">
          <div className="targetrow"><Bar w={14} h={14} r={999} /><Bar w="48%" h={20} /><Bar w={92} h={26} r={999} /><Bar w={64} h={26} r={999} /></div>
          <Bar w={86} h={14} />
          <div className="guidance-main">
            <Bar w={104} h={104} r={999} />
            <div className="guidance-text"><Bar w="min(190px,52vw)" h={58} /><Bar w="min(160px,44vw)" h={26} /><Bar w="min(210px,58vw)" h={14} /></div>
          </div>
          <div className="heroactions"><Bar h={52} r={12} /><Bar h={52} r={12} /></div>
        </section>
      </div>
    </main>
  </>);
}

// A thin bar across the top while data is refreshing in the background.
export const TopProgress = ({ active }: { active: boolean }) => (active ? <div className="progress" role="progressbar" aria-label="Updating" /> : null);

export const SlowNote = ({ show }: { show: boolean }) =>
  show ? <p className="note fade">Still connecting. The server may be waking up, this can take a few seconds.</p> : null;

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card state fade" role="alert">
      <span className="stateicon bad" aria-hidden="true">!</span>
      <b>Something went wrong</b>
      <p className="note">{message}</p>
      {onRetry && <button className="btn primary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="card state fade">
      <span className="stateicon" aria-hidden="true">
        <Logo size={30} />
      </span>
      <b>{title}</b>
      <p className="note">{text}</p>
      {action}
    </div>
  );
}
