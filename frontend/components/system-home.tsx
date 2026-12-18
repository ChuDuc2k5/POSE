import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Clock3, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { HomeConsultation, HomeNavigation, HomePropertySearch, FeaturedProperties } from './home-sections';
import styles from './system-home.module.css';
import { Brand } from './brand';
import type { Role } from '@/lib/roles';

const categories = [
  {
    index: '01',
    type: 'Apartment',
    label: 'Căn hộ',
    image: 'apartment',
    alt: 'Căn hộ với phòng khách rộng, ngập ánh sáng tự nhiên',
  },
  {
    index: '02',
    type: 'Villa',
    label: 'Biệt thự',
    image: 'villa',
    alt: 'Biệt thự sân vườn có hồ bơi riêng',
  },
  {
    index: '03',
    type: 'Office',
    label: 'Văn phòng',
    image: 'office',
    alt: 'Tòa nhà văn phòng hiện đại tại trung tâm thành phố',
  },
];

const benefits = [
  {
    icon: ShieldCheck,
    metric: '01',
    code: 'MINH BẠCH',
    title: 'Thông tin minh bạch',
    text: 'Tra cứu thông tin, hình ảnh và tình trạng bất động sản trong cùng một nơi.',
  },
  {
    icon: Star,
    metric: '02',
    code: 'TƯ VẤN',
    title: 'Tư vấn chuyên nghiệp',
    text: 'Chia sẻ nhu cầu để đội ngũ tư vấn đồng hành cùng bạn trên hành trình tìm kiếm.',
  },
  {
    icon: Clock3,
    metric: '03',
    code: 'CHỦ ĐỘNG',
    title: 'Chủ động kết nối',
    text: 'Hỏi Trợ lý AI về căn đang xem và chọn lịch đi xem khi phù hợp.',
  },
  {
    icon: Sparkles,
    metric: '04',
    code: '24/7 AI',
    title: 'Đồng hành mọi lúc',
    text: 'Sẵn sàng gợi ý bất động sản, đối chiếu ngân sách và kết nối chuyên viên bất cứ khi nào bạn cần.',
  },
];

const priorities = [
  {
    index: '01 / AN CƯ',
    quote: 'Một căn hộ đúng ngân sách, vị trí thuận tiện và một không gian thực sự thuộc về mình.',
    initial: 'N',
    name: 'Người mua nhà',
    detail: 'An cư & tận hưởng cuộc sống',
  },
  {
    index: '02 / ĐẦU TƯ',
    quote: 'Thông tin rõ ràng, dễ so sánh để tự tin hơn trước mỗi quyết định đầu tư.',
    initial: 'Đ',
    name: 'Nhà đầu tư',
    detail: 'Tìm kiếm giá trị dài hạn',
  },
  {
    index: '03 / DOANH NGHIỆP',
    quote: 'Một địa điểm phù hợp để doanh nghiệp phát triển và tạo nên những kết nối mới.',
    initial: 'D',
    name: 'Khách hàng doanh nghiệp',
    detail: 'Không gian cho sự phát triển',
  },
];

export function SystemHome({ role, name }: { role: Role | null; name?: string }) {
  return (
    <div className={styles.page} id="trang-chu">
      <HomeNavigation role={role} name={name} />
      <main>
        {/* ARQVA Cinematic Architectural Cover Hero */}
        <section className={styles.hero} aria-labelledby="home-heading">
          <div className={styles.heroBackdrop} aria-hidden="true">
            <Image
              src="/images/home/hero.webp"
              alt="Tòa căn hộ cao cấp bên đường chân trời thành phố lúc hoàng hôn"
              fill
              sizes="100vw"
              quality={90}
              priority
              loading="eager"
              className={styles.heroBackdropImg}
            />
            <div className={styles.heroShade} />
          </div>
          <div className={styles.heroRedLine} aria-hidden="true" />

          <div className={`${styles.container} ${styles.heroContent}`}>
            <div className={styles.heroTopMeta}>
              <div>
                <span className={styles.monoLabel}>HỆ THỐNG BẤT ĐỘNG SẢN / 001</span>
                <strong>TERAVA PRIVATE PROPERTY</strong>
              </div>
              <div>
                <span className={styles.monoLabel}>THỊ TRƯỜNG</span>
                <strong>TP.HCM · HÀ NỘI · ĐÀ NẴNG</strong>
              </div>
              <div>
                <span className={styles.monoLabel}>TRẠNG THÁI</span>
                <strong>TƯ VẤN &amp; ĐẶT LỊCH 24/7</strong>
              </div>
            </div>

            <div className={styles.heroCopy}>
              <h1 id="home-heading">Khám phá bất động sản cao cấp với TERAVA.</h1>
              <p>
                Tìm nhà, chung cư, biệt thự và dự án phù hợp với bạn. Khám phá thông tin rõ ràng, kết nối tư vấn và đến
                gần hơn với không gian lý tưởng.
              </p>
              <div className={styles.actions}>
                <Link href="#tim-kiem" className={styles.heroPrimaryButton}>
                  Tìm kiếm dự án <ArrowRight size={14} aria-hidden="true" />
                </Link>
                <Link href="#tu-van" className={styles.heroOutlineButton}>
                  Tư vấn miễn phí
                </Link>
              </div>
            </div>

            <div className={styles.coverBar}>
              <div className={styles.stats}>
                <div>
                  <span className={styles.monoLabel}>DANH MỤC</span>
                  <strong>6 loại hình</strong>
                  <small>Bất động sản đa dạng</small>
                </div>
                <div>
                  <span className={styles.monoLabel}>TRỢ LÝ AI</span>
                  <strong>24/7</strong>
                  <small>Chủ động tìm kiếm</small>
                </div>
                <div>
                  <span className={styles.monoLabel}>KẾT NỐI</span>
                  <strong>Một nơi</strong>
                  <small>Kết nối mọi nhu cầu</small>
                </div>
              </div>
              <Link href="#du-an" className={styles.coverViewLink}>
                XEM DỰ ÁN NỔI BẬT <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* 01 — Warm Limestone Editorial Index & Architectural Categories */}
        <section className={styles.introSection} aria-label="Danh mục và giới thiệu TERAVA">
          <div className={styles.container}>
            <div className={styles.sectionHeaderGrid}>
              <span className={styles.sectionIndex}>PRIVATE PORTFOLIO / 01</span>
              <div className={styles.sectionHeaderBody}>
                <h2>Không gian được tuyển chọn theo kiến trúc và giá trị dài hạn.</h2>
                <p>
                  Mỗi không gian sống và làm việc đều xứng đáng có thông tin minh bạch, tư vấn tận tâm và một hành trình
                  chọn lựa rõ ràng ngay từ bước đầu tiên.
                </p>
              </div>
            </div>

            <div className={styles.categoryGrid}>
              {categories.map((category) => (
                <Link href={`/properties?type=${category.type}`} key={category.type} className={styles.categoryCard}>
                  <div className={styles.categoryImage}>
                    <Image
                      src={`/images/home/${category.image}.webp`}
                      alt={category.alt}
                      width={1536}
                      height={1024}
                      sizes="(max-width: 760px) 100vw, 33vw"
                      quality={90}
                    />
                  </div>
                  <div className={styles.categoryMeta}>
                    <span>
                      <em>{category.index} /</em> {category.label}
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 02 — Architectural Search Bar & Featured Projects Gallery */}
        <section className={styles.discovery} aria-label="Khám phá bất động sản">
          <div className={styles.container}>
            <HomePropertySearch />
            <section id="du-an" className={styles.featured} aria-labelledby="featured-heading">
              <div className={styles.sectionHeading}>
                <div>
                  <span className={styles.sectionIndex}>DỰ ÁN NỔI BẬT / 02</span>
                  <h2 id="featured-heading">Dự án nổi bật</h2>
                  <p>Khám phá những lựa chọn cho không gian sống và làm việc của bạn.</p>
                </div>
                <Link href="/properties" className={styles.secondaryButton}>
                  Xem tất cả dự án <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
              <FeaturedProperties />
            </section>
          </div>
        </section>

        {/* 03 — ARQVA Warm Sand Philosophy Band (#CFC8BC) */}
        <section className={styles.benefits} id="ve-terava" aria-labelledby="benefits-heading">
          <div className={styles.container}>
            <div className={styles.philosophyGrid}>
              <div className={styles.philosophyIntro}>
                <span className={styles.sectionIndex}>PHILOSOPHY / 03</span>
                <h2 id="benefits-heading">Tại sao chọn TERAVA.</h2>
                <p>
                  Chúng tôi kết nối khách hàng với những cơ hội bất động sản phù hợp thông qua thông tin rõ ràng, tư vấn
                  tận tâm và sự đồng hành trong hành trình tìm kiếm.
                </p>
                <Link href="#tu-van" className={styles.primaryButton}>
                  Liên hệ tư vấn <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>

              <div className={styles.philosophyList}>
                {benefits.map(({ icon: Icon, metric, code, title, text }) => (
                  <article className={styles.philosophyItem} key={title}>
                    <div className={styles.philosophyItemMeta}>
                      <span className={styles.philosophyNumber}>{metric}</span>
                      <span className={styles.philosophyCode}>{code}</span>
                      <span className={styles.philosophyIcon} aria-hidden="true">
                        <Icon size={16} strokeWidth={1.6} />
                      </span>
                    </div>
                    <div className={styles.philosophyItemBody}>
                      <h3>{title}</h3>
                      <p>{text}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 04 — Editorial Audience Stories */}
        <section className={styles.priorities} id="dong-hanh" aria-labelledby="priorities-heading">
          <div className={styles.container}>
            <div className={styles.sectionHeading}>
              <div>
                <span className={styles.sectionIndex}>ĐỒNG HÀNH / 04</span>
                <h2 id="priorities-heading">Mỗi nhu cầu, một hành trình riêng.</h2>
                <p>TERAVA đồng hành cùng những điều bạn đang tìm kiếm.</p>
              </div>
            </div>
            <div className={styles.priorityGrid}>
              {priorities.map((item) => (
                <article key={item.name} className={styles.priorityCard}>
                  <span className={styles.priorityTag}>{item.index}</span>
                  <p>“{item.quote}”</p>
                  <div className={styles.person}>
                    <span>{item.initial}</span>
                    <div>
                      <strong>{item.name}</strong>
                      <small>{item.detail}</small>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 05 — Iconic ARQVA Terracotta Private Enquiry Band (#9E2F20) */}
        <section className={styles.consultation} id="tu-van" aria-labelledby="consultation-heading">
          <div className={`${styles.container} ${styles.consultationGrid}`}>
            <div className={styles.consultationCopy}>
              <span className={styles.consultationIndex}>PRIVATE ENQUIRY / 05</span>
              <h2 id="consultation-heading">Cần tư vấn dự án phù hợp?</h2>
              <p>TERAVA đồng hành cùng bạn tìm kiếm, so sánh và lựa chọn bất động sản theo nhu cầu thực tế.</p>
              <div className={styles.actions}>
                <a href="#dang-ky-tu-van" className={styles.whiteButton}>
                  Đăng ký tư vấn <ArrowRight size={14} aria-hidden="true" />
                </a>
                <Link href="/properties" className={styles.darkButton}>
                  Khám phá bất động sản
                </Link>
              </div>
            </div>
            <HomeConsultation />
          </div>
        </section>
      </main>

      {/* ARQVA Monumental Charcoal Footer (#1B1B19) */}
      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerGrid}>
            <div className={styles.footerAbout}>
              <Brand light />
              <p>
                Kết nối bất động sản và khách hàng bằng thông tin rõ ràng, sự chuyên nghiệp và những lựa chọn phù hợp.
              </p>
            </div>
            <div>
              <h3>Dịch vụ</h3>
              <Link href="/properties">Tìm bất động sản</Link>
              <a href="#tu-van">Tư vấn nhu cầu</a>
              <Link href="/properties?transaction=Rent">Bất động sản cho thuê</Link>
            </div>
            <div>
              <h3>Về TERAVA</h3>
              <a href="#ve-terava">Về chúng tôi</a>
              <a href="#du-an">Dự án nổi bật</a>
              <a href="#dong-hanh">Đồng hành cùng bạn</a>
            </div>
            <div>
              <h3>Hỗ trợ</h3>
              <a href="#tu-van">Liên hệ tư vấn</a>
              <Link href="/sign-in">Đăng nhập</Link>
              <Link href="/sign-up">Tạo tài khoản</Link>
            </div>
          </div>

          <div className={styles.footerWatermark} aria-hidden="true">
            <svg className={styles.footerWatermarkSvg} viewBox="0 0 680 120" preserveAspectRatio="xMidYMid meet">
              <text x="340" y="102" textAnchor="middle" className={styles.footerWatermarkText}>
                TERAVA
              </text>
            </svg>
          </div>

          <div className={styles.footerBottom}>
            <span>© {new Date().getFullYear()} TERAVA. PRIVATE PROPERTY SYSTEM.</span>
            <Link href="/terms">Chính sách bảo mật &amp; Điều khoản sử dụng</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
