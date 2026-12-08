import Link from "next/link";
import { ArrowRight, CheckCircle2, Sparkles, UsersRound } from "lucide-react";

export default function LandingPage() {
  return (
    <main className="landing-page">
      <header className="landing-header">
        <Link className="brand-lockup" href="/">
          <span className="brand-mark">C</span><span className="brand-name">CrewPulse</span>
        </Link>
        <Link className="button-outline" href="/login">Sign in</Link>
      </header>
      <section className="landing-hero">
        <div className="hero-copy">
          <span className="eyebrow"><Sparkles size={14} /> BUILT FOR TEAMS THAT MAKE IT HAPPEN</span>
          <h1>Great shifts start with a team that’s <span>in sync.</span></h1>
          <p>Bring people, daily operations, and team development into one clear rhythm. Less chasing. More great work.</p>
          <div className="hero-actions">
            <Link className="button-primary" href="/login">Get started <ArrowRight size={17} /></Link>
            <span className="hero-note"><CheckCircle2 size={16} /> A calmer way to run the day</span>
          </div>
        </div>
        <div aria-label="Illustrative CrewPulse dashboard preview with fictional sample metrics" className="hero-visual">
          <div className="preview-window">
            <div className="preview-top"><span className="preview-dots">● ● ●</span><span>Today at a glance</span><span className="preview-date">SAMPLE PREVIEW</span></div>
            <div className="preview-welcome"><div><span className="preview-caption">GOOD MORNING, TEAM</span><strong>Let’s make today count.</strong></div><div className="preview-spark">✦</div></div>
            <div className="preview-metrics">
              <div><span>Team members</span><strong>24</strong><small>Across your store</small></div>
              <div><span>Tasks on track</span><strong>86%</strong><small className="positive">↑ Looking good</small></div>
            </div>
            <div className="preview-tasks"><span className="preview-caption">TEAM PULSE</span><div><i className="pulse-dot green" /> Opening checklist <b>Done</b></div><div><i className="pulse-dot purple" /> Team huddle <b>In progress</b></div><div><i className="pulse-dot orange" /> Stock rotation <b>Up next</b></div></div>
            <div className="preview-team"><UsersRound size={17} /><span>Your people are the pulse of every shift.</span></div>
          </div>
          <div className="floating-badge"><span>✦</span> Great work, crew!</div>
        </div>
      </section>
      <footer className="landing-footer"><span>People first. Better shifts follow.</span><span>© 2026 CrewPulse</span></footer>
    </main>
  );
}
