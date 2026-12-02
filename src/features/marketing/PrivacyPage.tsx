import LegalLayout, { LegalSection } from "./LegalLayout";
import { usePageMeta } from "@shared/hooks/usePageMeta";

const MAIL = (
  <a href="mailto:support@studywithlumi.com">support@studywithlumi.com</a>
);

const PrivacyPage = () => {
  usePageMeta({ title: "Privacy Policy - Lumi AI", path: "/privacy" });
  return (
    <LegalLayout>
      <h1>Privacy Policy</h1>
      <p className="text-pencil! mb-8!">Last updated: December 2, 2026</p>
      <p className="mb-10! max-w-3xl">
        Lumi AI ("Lumi", "we", "us") runs the study app at studywithlumi.com
        (the "Service"). This policy says what we collect, what we do with it,
        who else handles it, and what you can do about it.
      </p>

      <LegalSection title="What we collect">
        <ul>
          <li>
            <strong>Your account.</strong> When you sign in with Google we
            receive your name, email address and profile picture.
          </li>
          <li>
            <strong>What you add and make.</strong> Your classes, the files you
            upload, your conversations with Lumi, your flashcards and how your
            reviews of them went, your practice tests and your answers, and any
            message you send to support.
          </li>
          <li>
            <strong>How much you use.</strong> A running count of how much of
            your weekly limit you have used, how much listening time, how much
            storage, and which days you studied. These are counts, not the
            content of what you asked.
          </li>
          <li>
            <strong>Your plan.</strong> Whether your account is on Free or Pro.
          </li>
          <li>
            <strong>Approximate region and time zone.</strong> Your browser
            tells us its time zone, so that your week and your study days follow
            your own clock, and we keep a coarse region (a continent) from it.
            We do not collect your precise location.
          </li>
          <li>
            <strong>Technical records.</strong> Our hosting provider keeps
            ordinary server logs, such as the time of a request and whether it
            failed.
          </li>
        </ul>
        <p>
          We do not run advertising or third-party analytics trackers in the
          app.
        </p>
      </LegalSection>

      <LegalSection title="What is kept on your device">
        <p>
          Your browser stores what is needed to keep you signed in and to open
          the app quickly: your sign-in session, your settings and theme, a copy
          of the chat you had open, and the last-known list of your classes and
          cards. Signing out removes them. We do not use advertising cookies.
        </p>
      </LegalSection>

      <LegalSection title="How we use it">
        <ul>
          <li>To run the Service: store your material and show it to you.</li>
          <li>
            To write what you ask for: answers, flashcards, practice tests and
            the marking of your written answers, from your material and your
            questions.
          </li>
          <li>To schedule your reviews and show your progress.</li>
          <li>To apply the limits of your plan.</li>
          <li>To keep the Service secure and prevent abuse.</li>
          <li>To answer you when you write to support.</li>
        </ul>
        <p>
          We do not sell your personal information, and we do not use your
          content to train AI models.
        </p>
      </LegalSection>

      <LegalSection title="AI and the companies that help us">
        <p>
          Lumi is built on services run by other companies. They handle your
          information only to provide their service to us, under their own
          data-processing terms.
        </p>
        <ul>
          <li>
            <strong>Anthropic</strong> provides the AI model (Claude). When you
            ask a question, make cards or a test, or have answers marked, your
            question and the parts of your material it is about are sent to
            Anthropic to write the reply. If you switch on web search for a
            question, the search is run through Anthropic too.
          </li>
          <li>
            <strong>ElevenLabs</strong> provides the voice. When you press
            Listen, the text of that one answer is sent to ElevenLabs to be read
            aloud.
          </li>
          <li>
            <strong>Supabase</strong> hosts the database, your uploaded files
            and sign-in.
          </li>
          <li>
            <strong>Google</strong> provides sign-in.
          </li>
          <li>
            <strong>Brevo</strong> handles our email. Messages you send from the
            Help page or to support reach us through it, and so do our replies.
            Your name and email address are kept there so we can tell you about
            changes to Lumi; every such email has a link to stop them.
          </li>
          <li>
            <strong>Vercel</strong> hosts the app, and <strong>Upstash</strong>{" "}
            keeps the usage counts.
          </li>
        </ul>
        <p>
          We also share information where the law requires it. Some of these
          companies process data in the United States or other countries.
        </p>
      </LegalSection>

      <LegalSection title="Who can see your content">
        <p>
          Your classes, files, conversations, cards and tests are private to
          your account: the database only returns them to you. The people who
          run Lumi can see account details (name, email, region, how many
          classes and files you have, how much storage you use) in order to run
          the Service and give support. We do not read your content except where
          you ask for help with it or where it is needed to investigate abuse or
          a fault.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          We keep your information for as long as your account exists. You can
          delete a file, a class, a set of cards, a test or a conversation at
          any time, and it is removed.
        </p>
        <p>
          You can delete your account from Settings, or by writing to {MAIL}.
          Deleting it removes your classes, files, conversations, cards, tests
          and profile. We keep your email address for 30 days after that, so the
          same account cannot be recreated straight away, and then remove it.
        </p>
        <p>
          If you leave Pro while keeping more files than the Free plan holds,
          you have 30 days to bring your storage under the Free limit. After
          that, the newest files over the limit may be removed.
        </p>
      </LegalSection>

      <LegalSection title="Your choices and rights">
        <p>
          Depending on where you live, you may have the right to see, correct,
          export or delete your personal information, and to object to how it is
          used. Write to {MAIL} and we will answer.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          The Service is not for children under 13, or under the age your
          country requires for consent. We do not knowingly collect their
          information. If you believe a child has given us information, write to
          us and we will remove it.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Data is encrypted in transit. Access to your content is restricted to
          your account by rules in the database itself, and files are kept in
          private storage. No service can promise perfect security: keep your
          Google account secure, since it is the key to this one.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          When we change this policy we change the date at the top. If a change
          is significant we will say so in the app.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>Questions about this policy? Write to {MAIL}.</p>
      </LegalSection>
    </LegalLayout>
  );
};

export default PrivacyPage;
