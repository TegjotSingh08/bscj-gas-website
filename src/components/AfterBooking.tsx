import { business, cancellationPolicy, cp12 } from "@/lib/business";

/**
 * What happens between pressing "confirm" and having the paperwork, and how
 * the engineer gets in.
 *
 * Each line describes something the booking flow or the published terms already
 * do. No arrival window, reminder or delivery time is promised, because none
 * has been confirmed.
 */
const STEPS = [
  {
    title: "You are booked in",
    body: "The time you choose goes straight into the engineer’s diary. We email you the details with a booking reference.",
  },
  {
    title: "The engineer visits",
    body: `A Gas Safe registered engineer does the work. A gas safety check usually takes about ${cp12.durationMinutes} minutes.`,
  },
  {
    title: "You pay",
    body: `${cp12.payment}. If anything needs repair, we explain it and agree the cost with you before doing extra work.`,
  },
  {
    title: "You get your certificate",
    body: "With a gas safety check, the certificate is completed at the property and a digital copy is emailed to you free of charge.",
  },
] as const;

const ACCESS = [
  {
    title: "You will be there",
    body: "Someone aged 18 or over needs to let the engineer in and give access to the boiler, the meter and each gas appliance being checked.",
  },
  {
    title: "Your tenant will be there",
    body: "Tell them the time you booked. You can give us their name and number in case we need to reach them.",
  },
  {
    title: "Nobody lives there",
    body: "Someone aged 18 or over still needs to be there. If that is difficult, call us before you book.",
    talk: true,
  },
] as const;

export function AfterBooking({ idPrefix }: { idPrefix: string }) {
  return (
    <div>
      <ol className="after-steps grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step.title} className="relative flex gap-4 lg:block">
            <span
              aria-hidden="true"
              className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 text-base font-extrabold text-flame-400 ring-8 ring-white"
            >
              {index + 1}
            </span>
            <div className="min-w-0 lg:mt-5">
              <h3 className="text-lg font-bold text-navy-900">{step.title}</h3>
              <p className="mt-1.5 text-base leading-relaxed text-navy-700">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-12 rounded-3xl bg-navy-50 p-[min(1.5rem,6vw)] sm:p-9">
        <h3 className="text-xl font-extrabold tracking-tight text-navy-900 sm:text-2xl">
          Letting the engineer in
        </h3>
        <dl className="mt-6 grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-3">
          {ACCESS.map((item) => (
            <div key={item.title} className="border-l-2 border-flame-500 pl-4">
              <dt className="text-base font-bold text-navy-900">{item.title}</dt>
              <dd className="mt-1 text-base leading-relaxed text-navy-700">
                {item.body}
                {"talk" in item && (
                  <span className="mt-1 block">
                    <a
                      href={business.phoneHref}
                      data-analytics-id={`${idPrefix}-access-call`}
                      className="inline-block py-1 font-bold text-flame-700 underline underline-offset-4"
                    >
                      Call {business.phoneDisplay}
                    </a>
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-7 border-t border-navy-200 pt-5 text-base leading-relaxed text-navy-700">
          There is a box for parking, gate codes and anything else we should
          know. {cancellationPolicy.cancelSummary}
        </p>
      </div>
    </div>
  );
}
