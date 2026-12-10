interface IntroMessageSectionProps {
  paragraphs: string[];
}

export function IntroMessageSection({ paragraphs }: IntroMessageSectionProps) {
  return (
    <section
      id="intro"
      aria-label="Celebration introduction"
      className="mx-auto w-full max-w-xl px-6 pt-2 pb-5 text-center sm:px-8"
    >
      <div className="space-y-3.5">
        {paragraphs.map((paragraph, index) => (
          <p
            key={index}
            className="text-[15px] sm:text-base leading-[1.68] text-[#2A2322]"
          >
            {paragraph}
          </p>
        ))}
      </div>
    </section>
  );
}
