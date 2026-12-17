import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, BriefcaseBusiness, Building2, CheckCircle2,
  Clock3, FileCheck2, Headphones, Landmark, Layers3,
  LockKeyhole, MessageCircle, Phone, Search, ShieldCheck, Store,
  Tags, Target, UsersRound
} from 'lucide-react';
import Footer from '../components/Footer';
import { useSettings } from '../contexts/SettingsContext';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '../components/ui/accordion';
import '../TrademarkRegistration.css';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const faqs = [
  ['What is trademark registration?', 'Trademark registration is the legal process of registering a distinctive brand identifier, such as a name or logo, with the Trade Marks Registry.'],
  ['Can I register my business name and logo separately?', 'Yes. A wordmark and a logo/device mark can be filed as separate applications.'],
  ['How long is a registered trademark valid?', 'A registered trademark is valid for 10 years and can be renewed for successive 10-year periods.'],
  ['Can I apply for a trademark before starting my business?', 'Yes. An application can be filed on a proposed-to-be-used basis, subject to applicable requirements.'],
  ['What happens if my trademark application receives an objection?', 'An appropriate response may be filed addressing the examination objections. A hearing may also be required, depending on the case.'],
  ['Does filing a trademark application mean my brand is registered?', 'No. Filing creates an application, not an automatic registration. The application must go through the applicable examination and registration process.'],
  ['Can I register my trademark in multiple classes?', 'Yes. A single application can cover multiple classes, with the applicable fee payable for each class.']
];

function trackConversion(type) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', type, {
      send_to: 'G-X68XCHT3W6',
      event_category: 'Trademark Registration',
      event_label: type
    });
  }
}

function getMetaPhone(settingsPhone) {
  return (settingsPhone || '+91-7045861090').split(',')[0].trim();
}

function getTelPhone(phone) {
  return phone.replace(/[^\d+]/g, '');
}

function getWhatsAppPhone(phone) {
  return phone.replace(/\D/g, '').replace(/^0/, '');
}

const TrademarkRegistration = () => {
  const { settings } = useSettings();
  const [form, setForm] = useState({ fullName: '', mobile: '', brandName: '', businessType: '', website: '' });
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);

  const phone = getMetaPhone(settings.company_phone);
  const telPhone = getTelPhone(phone);
  const whatsappPhone = getWhatsAppPhone(phone);

  useEffect(() => {
    document.title = 'Trademark Registration in India | HD MONKS';
    const description = 'Register your trademark in India with HD MONKS. Get professional assistance with trademark search, application filing, documentation and tracking.';
    let metaDescription = document.querySelector('meta[name="description"]');
    if (!metaDescription) {
      metaDescription = document.createElement('meta');
      metaDescription.name = 'description';
      document.head.appendChild(metaDescription);
    }
    metaDescription.setAttribute('content', description);

    const ogTags = [
      ['og:title', 'Trademark Registration in India | HD MONKS'],
      ['og:description', description],
      ['og:type', 'website'],
      ['og:url', 'https://www.hdmonks.com/trademark-registration/']
    ];
    const previous = [];
    ogTags.forEach(([property, content]) => {
      let tag = document.querySelector(`meta[property="${property}"]`);
      previous.push({ tag, property });
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute('property', property);
        document.head.appendChild(tag);
      }
      tag.setAttribute('content', content);
    });

    let faqSchema = document.getElementById('trademark-faq-schema');
    if (!faqSchema) {
      faqSchema = document.createElement('script');
      faqSchema.id = 'trademark-faq-schema';
      faqSchema.type = 'application/ld+json';
      document.head.appendChild(faqSchema);
    }
    faqSchema.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map(([question, answer]) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer }
      }))
    });

    return () => {
      if (faqSchema) faqSchema.remove();
    };
  }, []);

  const scrollToForm = () => {
    trackConversion('consultation_cta_click');
    document.getElementById('trademark-enquiry')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: '' }));
    if (status.message) setStatus({ type: '', message: '' });
  };

  const validate = () => {
    const nextErrors = {};
    if (!form.fullName.trim()) nextErrors.fullName = 'Please enter your full name.';
    const mobile = form.mobile.replace(/[^\d]/g, '');
    if (!/^(?:\+?91)?[6-9]\d{9}$/.test(form.mobile.replace(/\s|-/g, '')) && !/^[6-9]\d{9}$/.test(mobile)) {
      nextErrors.mobile = 'Enter a valid 10-digit Indian mobile number.';
    }
    if (!form.brandName.trim()) nextErrors.brandName = 'Please enter your business or brand name.';
    if (!form.businessType) nextErrors.businessType = 'Please select a business type.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;
    if (submitting) return;

    setSubmitting(true);
    setStatus({ type: '', message: '' });
    const normalizedMobile = form.mobile.replace(/[^\d]/g, '').slice(-10);
    try {
      const response = await axios.post(`${API}/contact`, {
        full_name: form.fullName.trim(),
        email: '',
        phone: normalizedMobile,
        company: form.brandName.trim(),
        business_type: form.businessType,
        message: `Trademark registration enquiry for ${form.brandName.trim()}.`,
        service_interest: 'Trademark Registration',
        website: form.website
      });
      if (response.data.success) {
        setStatus({ type: 'success', message: 'Thank you! Our team will contact you shortly.' });
        setForm({ fullName: '', mobile: '', brandName: '', businessType: '', website: '' });
        trackConversion('trademark_form_submission');
      } else {
        setStatus({ type: 'error', message: 'We could not submit your enquiry. Please try again or call us.' });
      }
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.response?.status === 429
          ? 'Too many attempts. Please wait a few minutes before trying again.'
          : 'Submission failed. Please try again or contact us by phone or WhatsApp.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  const benefitCards = [
    { icon: Landmark, title: 'Legal Protection', text: 'Establish legal rights over your registered trademark.' },
    { icon: BadgeCheck, title: 'Brand Identity', text: 'Protect the identity that makes your business recognisable.' },
    { icon: TrendingIcon, title: 'Business Growth', text: 'Build brand value and support long-term business expansion.' },
    { icon: LockKeyhole, title: 'Exclusive Rights', text: 'Gain statutory rights for specified goods or services.' }
  ];

  return (
    <div className="trademark-page">
      <header className="tm-header">
        <div className="tm-container tm-header-inner">
          <Link to="/" className="tm-brand" aria-label="HD MONKS home">
            {settings.company_logo_url ? (
              <img src={settings.company_logo_url} alt={`${settings.company_name || 'HD MONKS'} logo`} />
            ) : (
              <strong>{settings.company_name || 'HD MONKS'}</strong>
            )}
          </Link>
          <div className="tm-header-service">Trademark Registration</div>
          <div className="tm-header-actions">
            <a className="tm-phone" href={`tel:${telPhone}`} onClick={() => trackConversion('call_click')} aria-label={`Call ${phone}`}>
              <Phone size={17} /> <span>{phone}</span>
            </a>
            <button type="button" className="tm-header-cta" onClick={scrollToForm}>Get Free Consultation</button>
          </div>
        </div>
      </header>

      <main>
        <section className="tm-hero">
          <div className="tm-container tm-hero-grid">
            <div className="tm-hero-copy">
              <div className="tm-eyebrow">Trademark Registration Services in India</div>
              <h1>Protect Your Brand. <span>Secure Your Identity.</span></h1>
              <p>Register your trademark in India with professional assistance from HD MONKS. Get guidance with trademark search, class selection, application filing, documentation and application tracking.</p>
              <div className="tm-benefits">
                <div><ShieldCheck /> <span>Brand Name Protection</span></div>
                <div><FileCheck2 /> <span>Professional Filing Assistance</span></div>
                <div><Clock3 /> <span>Application Status Guidance</span></div>
              </div>
              <div className="tm-hero-actions">
                <button type="button" className="tm-button tm-button-primary" onClick={scrollToForm}>Get Free Consultation <ArrowRight /></button>
                <a className="tm-button tm-button-secondary" href={`tel:${telPhone}`} onClick={() => trackConversion('call_click')}><Phone /> Talk to Our Experts</a>
              </div>
            </div>

            <div className="tm-form-card" id="trademark-enquiry">
              <div className="tm-form-heading">
                <div className="tm-form-icon"><ShieldCheck /></div>
                <div>
                  <h2>Get Your Trademark Registration Started</h2>
                  <p>Share your details and our team will help you understand the next steps.</p>
                </div>
              </div>
              <form onSubmit={handleSubmit} noValidate>
                <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
                  <label htmlFor="trademark-website">Leave this field empty</label>
                  <input id="trademark-website" name="website" type="text" value={form.website} onChange={handleChange} tabIndex={-1} autoComplete="off" />
                </div>
                <div className="tm-field">
                  <label htmlFor="fullName">Full Name</label>
                  <input id="fullName" name="fullName" value={form.fullName} onChange={handleChange} placeholder="Enter your full name" aria-invalid={Boolean(errors.fullName)} />
                  {errors.fullName && <small className="tm-error">{errors.fullName}</small>}
                </div>
                <div className="tm-field">
                  <label htmlFor="mobile">Mobile Number</label>
                  <input id="mobile" name="mobile" type="tel" inputMode="tel" value={form.mobile} onChange={handleChange} placeholder="+91 98765 43210" aria-invalid={Boolean(errors.mobile)} />
                  {errors.mobile && <small className="tm-error">{errors.mobile}</small>}
                </div>
                <div className="tm-field">
                  <label htmlFor="brandName">Business / Brand Name</label>
                  <input id="brandName" name="brandName" value={form.brandName} onChange={handleChange} placeholder="Enter your brand name" aria-invalid={Boolean(errors.brandName)} />
                  {errors.brandName && <small className="tm-error">{errors.brandName}</small>}
                </div>
                <div className="tm-field">
                  <label htmlFor="businessType">Business Type</label>
                  <select id="businessType" name="businessType" value={form.businessType} onChange={handleChange} aria-invalid={Boolean(errors.businessType)}>
                    <option value="">Select business type</option>
                    <option>Individual</option>
                    <option>Startup</option>
                    <option>Private Limited Company</option>
                    <option>Partnership / LLP</option>
                    <option>Other</option>
                  </select>
                  {errors.businessType && <small className="tm-error">{errors.businessType}</small>}
                </div>
                <button type="submit" className="tm-submit" disabled={submitting}>
                  {submitting ? 'Submitting...' : 'Get Free Consultation'}
                </button>
                <p className="text-xs text-gray-600">
                  Your contact details are sent to HD MONKS so our team can respond to this inquiry.
                </p>
                {status.message && (
                  <div className={`tm-status ${status.type}`} role="status">{status.message}</div>
                )}
              </form>
            </div>
          </div>
        </section>

        <section className="tm-section">
          <div className="tm-container">
            <div className="tm-section-heading">
              <div className="tm-eyebrow tm-eyebrow-dark">Why Protect Your Brand</div>
              <h2>Your Brand Is Your Identity. Protect It.</h2>
              <p>Your business name, logo and brand identity distinguish you from competitors. Trademark registration helps establish legal rights over your registered mark and protects your brand identity.</p>
            </div>
            <div className="tm-card-grid tm-four-grid">
              {benefitCards.map(({ icon: Icon, title, text }) => (
                <article className="tm-feature-card" key={title}>
                  <div className="tm-feature-icon"><Icon /></div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="tm-section tm-section-tint">
          <div className="tm-container">
            <div className="tm-section-heading">
              <div className="tm-eyebrow tm-eyebrow-dark">Trademarkable Brand Assets</div>
              <h2>Protect More Than Just Your Business Name</h2>
            </div>
            <div className="tm-card-grid tm-mark-grid">
              {[
                [Tags, 'Wordmark', 'Protect your business name, brand name or tagline.', 'Aa'],
                [BriefcaseBusiness, 'Logo / Device Mark', 'Protect your distinctive logo or visual brand identity.', '◆'],
                [MessageCircle, 'Tagline', 'Protect distinctive phrases associated with your brand.', '“ ”'],
                [Layers3, 'Other Distinctive Marks', 'Certain shapes, sounds and other distinctive signs may qualify.', '◎']
              ].map(([Icon, title, text, symbol]) => (
                <article className="tm-mark-card" key={title}>
                  <div className="tm-mark-visual"><span>{symbol}</span><Icon /></div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="tm-section">
          <div className="tm-container">
            <div className="tm-section-heading">
              <div className="tm-eyebrow tm-eyebrow-dark">Simple, Guided Process</div>
              <h2>Trademark Registration Made Simple</h2>
            </div>
            <div className="tm-process">
              {[
                [Search, 'Trademark Search', 'We help check existing trademark records and identify potential similarities or conflicts.'],
                [Layers3, 'Class & Document Assessment', 'Identify the relevant trademark class and prepare the required application details.'],
                [FileCheck2, 'Application Filing', 'Assist with preparing and filing the trademark application using Form TM-A.'],
                [Headphones, 'Application Tracking', 'Monitor application progress and provide assistance with examination-related requirements, if applicable.']
              ].map(([Icon, title, text], index) => (
                <article className="tm-process-step" key={title}>
                  <div className="tm-step-number">{index + 1}</div>
                  <div className="tm-step-icon"><Icon /></div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
            <p className="tm-disclaimer">The application may proceed through examination, publication and opposition stages before registration. Actual outcomes and timelines depend on the Registry's process and any objections or oppositions.</p>
          </div>
        </section>

        <section className="tm-section tm-section-tint">
          <div className="tm-container">
            <div className="tm-section-heading">
              <h2>Trademark Registration for Every Growing Business</h2>
            </div>
            <div className="tm-card-grid tm-four-grid">
              {[
                [UsersRound, 'Startups & Entrepreneurs', 'Protect your brand from the early stages of your business.'],
                [Building2, 'Small & Medium Businesses', 'Strengthen your brand identity as your business grows.'],
                [Store, 'E-commerce Businesses', 'Protect your brand across online marketplaces and channels.'],
                [BriefcaseBusiness, 'Established Companies', 'Secure brand assets and support business expansion.']
              ].map(([Icon, title, text]) => (
                <article className="tm-audience-card" key={title}>
                  <Icon />
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="tm-section">
          <div className="tm-container tm-why-grid">
            <div className="tm-why-copy">
              <div className="tm-eyebrow tm-eyebrow-dark">Why Choose HD MONKS</div>
              <h2>Your Business Deserves the Right Guidance</h2>
              <p>Practical support, clear communication and a business-focused approach for your trademark requirements.</p>
              <button type="button" className="tm-button tm-button-primary" onClick={scrollToForm}>Speak with an Expert <ArrowRight /></button>
            </div>
            <div className="tm-why-list">
              {[
                ['End-to-End Assistance', 'Support throughout the trademark application process.'],
                ['Professional Guidance', 'Help with documentation, trademark classes and filing requirements.'],
                ['Transparent Communication', 'Understand the application stages and associated costs.'],
                ['Business-Focused Approach', 'Solutions designed for startups, MSMEs and established businesses.']
              ].map(([title, text]) => (
                <article key={title}>
                  <CheckCircle2 />
                  <div><h3>{title}</h3><p>{text}</p></div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="tm-section tm-pricing-section">
          <div className="tm-container">
            <div className="tm-section-heading">
              <div className="tm-eyebrow tm-eyebrow-dark">Government Filing Fees</div>
              <h2>Understand Your Trademark Registration Costs</h2>
            </div>
            <div className="tm-pricing-grid">
              <article className="tm-price-card">
                <div className="tm-price-label">Individuals / Startups / Small Enterprises</div>
                <div className="tm-price">₹4,500</div>
                <p>Official government e-filing fee per mark, per class.</p>
              </article>
              <article className="tm-price-card">
                <div className="tm-price-label">Other Applicants</div>
                <div className="tm-price">₹9,000</div>
                <p>Official government e-filing fee per mark, per class.</p>
              </article>
            </div>
            <p className="tm-disclaimer tm-price-disclaimer">Government filing fees are separate from professional service charges, if applicable. The applicable government fee depends on applicant eligibility and the number of marks and classes.</p>
          </div>
        </section>

        <section className="tm-section tm-faq-section">
          <div className="tm-container tm-faq-grid">
            <div className="tm-faq-heading">
              <div className="tm-eyebrow tm-eyebrow-dark">Frequently Asked Questions</div>
              <h2>Clear Answers Before You Apply</h2>
              <p>Understand the trademark process and what to expect.</p>
            </div>
            <Accordion type="single" collapsible className="tm-faq">
              {faqs.map(([question, answer], index) => (
                <AccordionItem key={question} value={`item-${index}`} className="tm-faq-item">
                  <AccordionTrigger className="tm-faq-trigger">
                    <span>{question}</span>
                  </AccordionTrigger>
                  <AccordionContent className="tm-faq-content"><p>{answer}</p></AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        <section className="tm-final-cta">
          <div className="tm-container tm-final-inner">
            <div>
              <div className="tm-eyebrow">Take the Next Step</div>
              <h2>Ready to Protect Your Brand?</h2>
              <p>Don't leave your brand identity unprotected. Take the first step towards securing your business name or logo with HD MONKS.</p>
            </div>
            <div className="tm-final-actions">
              <button type="button" className="tm-button tm-button-outline" onClick={scrollToForm}>Get a Free Consultation</button>
            </div>
          </div>
        </section>
      </main>

      <Footer />

      <div className="tm-mobile-bar" aria-label="Quick contact actions">
        <a href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent('Hello HD MONKS, I need help with trademark registration.')}`} target="_blank" rel="noreferrer" onClick={() => trackConversion('whatsapp_click')}>
          <MessageCircle /> WhatsApp
        </a>
        <a href={`tel:${telPhone}`} onClick={() => trackConversion('call_click')}>
          <Phone /> Call Now
        </a>
      </div>
    </div>
  );
};

const TrendingIcon = Target;

export default TrademarkRegistration;
