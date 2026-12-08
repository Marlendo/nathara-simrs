/**
 * @file dashboard-preview.tsx
 * @path apps/frontend/src/components/landing/dashboard-preview.tsx
 * @description Visual pratinjau dasbor untuk hero. Data ilustratif, bukan data pasien/real-time.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import {
  CalendarCheck2,
  Check,
  ClipboardList,
  FlaskConical,
  LockKeyhole,
  TrendingUp,
  UserRoundCheck,
  Users,
} from "lucide-react";

const PREVIEW_STATS = [
  { label: "Pasien terdaftar", value: "1.248", meta: "+ 8,2%", icon: Users },
  { label: "Janji hari ini", value: "96", meta: "+ 12", icon: CalendarCheck2 },
  { label: "Antrean aktif", value: "24", meta: "7 poli", icon: ClipboardList },
];

const VISIT_TREND = [
  { day: "Sen", height: 46 },
  { day: "Sel", height: 62 },
  { day: "Rab", height: 52 },
  { day: "Kam", height: 78 },
  { day: "Jum", height: 68 },
  { day: "Sab", height: 88 },
  { day: "Min", height: 58 },
];

const ACTIVITIES = [
  { label: "Pendaftaran pasien baru selesai", time: "09:42", icon: Check, tone: "blue" },
  { label: "Hasil laboratorium tersedia", time: "09:18", icon: FlaskConical, tone: "cyan" },
  { label: "Jadwal dokter diperbarui", time: "08:55", icon: CalendarCheck2, tone: "slate" },
];

export function DashboardPreview() {
  return (
    <div className="lp-preview">
      <div aria-hidden="true" className="lp-preview__glow" />
      <div aria-hidden="true" className="lp-preview__grid" />

      <div className="lp-preview__window">
        <div className="lp-preview__bar">
          <span aria-hidden="true" className="lp-preview__dots">
            <i />
            <i />
            <i />
          </span>
          <span className="lp-preview__title">Ringkasan Operasional</span>
          <span className="lp-preview__badge">Hari ini</span>
        </div>

        <div className="lp-preview__body">
          <div className="lp-preview__intro">
            <div>
              <p className="lp-preview__caption">Dasbor rumah sakit</p>
              <h3>Layanan dalam satu tampilan</h3>
            </div>
            <span className="lp-preview__live">
              <i aria-hidden="true" />
              Sistem aktif
            </span>
          </div>

          <div className="lp-stat-grid">
            {PREVIEW_STATS.map((stat) => {
              const Icon = stat.icon;
              return (
                <div className="lp-stat" key={stat.label}>
                  <div className="lp-stat__top">
                    <span className="lp-stat__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lp-stat__meta">
                      <TrendingUp aria-hidden="true" />
                      {stat.meta}
                    </span>
                  </div>
                  <p className="lp-stat__value">{stat.value}</p>
                  <p className="lp-stat__label">{stat.label}</p>
                </div>
              );
            })}
          </div>

          <div className="lp-preview__charts">
            <div className="lp-chart-card">
              <div className="lp-card-head">
                <span>Tren Kunjungan</span>
                <span className="lp-card-head__meta">7 hari terakhir</span>
              </div>
              <div
                className="lp-chart"
                role="img"
                aria-label="Grafik batang tren kunjungan tujuh hari ilustratif"
              >
                {VISIT_TREND.map((item) => (
                  <div className="lp-chart__col" key={item.day}>
                    <span className="lp-chart__bar" style={{ height: `${item.height}%` }} />
                    <span className="lp-chart__day">{item.day}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lp-chart-card">
              <div className="lp-card-head">
                <span>Tempat Tidur</span>
                <span className="lp-card-head__meta">Ketersediaan</span>
              </div>
              <div className="lp-bed">
                <div className="lp-ring" aria-hidden="true">
                  <div className="lp-ring__inner">
                    <strong>62%</strong>
                    <span>terisi</span>
                  </div>
                </div>
                <div className="lp-bed__legend">
                  <span>
                    <i className="lp-bed__dot lp-bed__dot--used" /> Terisi
                  </span>
                  <span>
                    <i className="lp-bed__dot lp-bed__dot--free" /> Tersedia
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="lp-activity">
            <div className="lp-card-head">
              <span>Aktivitas Terkini</span>
              <span className="lp-card-head__meta">Ringkasan</span>
            </div>
            <ul className="lp-activity__list">
              {ACTIVITIES.map((activity) => {
                const Icon = activity.icon;
                return (
                  <li className="lp-activity__item" key={activity.label}>
                    <span className={`lp-activity__icon lp-activity__icon--${activity.tone}`}>
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lp-activity__label">{activity.label}</span>
                    <time className="lp-activity__time">{activity.time}</time>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>

      <div className="lp-float-card lp-float-card--staff">
        <span className="lp-float-card__icon">
          <UserRoundCheck aria-hidden="true" />
        </span>
        <span>
          <strong>Aktivitas Staf</strong>
          <small>Peran dan izin terkontrol</small>
        </span>
      </div>

      <div className="lp-float-card lp-float-card--secure">
        <LockKeyhole aria-hidden="true" />
        <span>Akses data aman</span>
      </div>

      <p className="lp-preview__note">Pratinjau antarmuka — data ilustratif</p>
    </div>
  );
}
