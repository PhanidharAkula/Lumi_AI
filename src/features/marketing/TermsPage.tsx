import { Link } from "react-router-dom";
import LegalLayout, { LegalSection } from "./LegalLayout";
import { usePageMeta } from "@shared/hooks/usePageMeta";

const MAIL = (
  <a href="mailto:support@studywithlumi.com">support@studywithlumi.com</a>
);

const TermsPage = () => {
  usePageMeta({ title: "Terms of Service - Lumi AI", path: "/terms" });
  return (
    <LegalLayout>
      <h1>Terms of Service</h1>
      <p className="text-pencil! mb-8!">Last updated: December 2, 2026</p>
      <p className="mb-10! max-w-3xl">
        These terms cover your use of Lumi AI (the "Service") at
        studywithlumi.com. By using the Service you agree to them. If you do not
        agree, please do not use it.
      </p>

      <LegalSection title="The Service">
        <p>
          Lumi AI is a study app. You add your course material, and Lumi writes
          flashcards and practice tests from it, brings each card back for
          review before you would forget it, marks your written answers, answers
          your questions about the material, and can read its answers aloud.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <p>
          You sign in with Google. You are responsible for what happens under
          your account and for keeping your Google account secure. You must be
          at least 13, or the age your country requires, to use the Service. One
          person, one account: do not share it or create accounts to get round a
          limit.
        </p>
      </LegalSection>

      <LegalSection title="Plans and limits">
        <p>
          The Service has a Free plan and a Pro plan. Each has limits on how
          much you can ask Lumi in a week and how much you can store, and some
          features are part of Pro only. The limits of your plan are shown in
          the app. A week runs from Monday to Sunday on your own clock.
        </p>
        <p>
          We may change what a plan includes. If we reduce something you rely
          on, we will say so in the app before it takes effect.
        </p>
        <p>
          You can go back to Free at any time. If you then keep more files than
          the Free plan holds, you cannot add more until you are under its
          limit, and you have 30 days to delete down to it. After that, the
          newest files over the limit may be removed.
        </p>
      </LegalSection>

      <LegalSection title="Your content">
        <p>
          The classes, files, questions and other content you add remain yours.
          You give us permission to store and process them only to provide the
          Service to you, which includes sending them to the companies that help
          us run it (see the <Link to="/privacy">Privacy Policy</Link>). You are
          responsible for having the right to upload what you upload: do not add
          material you are not allowed to copy or share.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You agree not to:</p>
        <ul>
          <li>upload unlawful, infringing or harmful content;</li>
          <li>
            use the Service to cheat in an exam or to hand in work that your
            school or university requires to be your own;
          </li>
          <li>
            try to disrupt the Service, get round its limits, reverse engineer
            it, or reach data that is not yours;
          </li>
          <li>
            use automated means to send requests in bulk, or resell access to
            the Service;
          </li>
          <li>use the Service in any way that breaks the law.</li>
        </ul>
      </LegalSection>

      <LegalSection title="What Lumi writes">
        <p>
          Answers, flashcards, tests, marking and spoken answers are written by
          AI. They can be wrong, incomplete or out of date, including when they
          are written from your own material. They are a study aid, not
          professional, legal, medical or academic advice, and a mark given by
          Lumi is not a grade from your institution. Check anything that matters
          against your course material and your teacher, and follow your
          institution&apos;s rules on academic integrity.
        </p>
      </LegalSection>

      <LegalSection title="Our rights in the Service">
        <p>
          The Service, including its software, design and name, belongs to Lumi
          AI and is protected by law. These terms do not give you any right to
          our name or branding.
        </p>
      </LegalSection>

      <LegalSection title="Ending your use">
        <p>
          You can stop using the Service and delete your account at any time
          from Settings, or by writing to {MAIL}. We may suspend or close an
          account that breaks these terms, or where that is needed to protect
          the Service or the people who use it.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          We work to keep the Service running, but it may be unavailable at
          times, for maintenance or for reasons outside our control, and
          features may change. Keep your own copies of files that matter to you:
          the Service is not a backup.
        </p>
      </LegalSection>

      <LegalSection title="Disclaimers">
        <p>
          The Service is provided &quot;as is&quot; and &quot;as
          available&quot;, without warranties of any kind, to the fullest extent
          the law allows.
        </p>
      </LegalSection>

      <LegalSection title="Limit of liability">
        <p>
          To the fullest extent the law allows, Lumi AI is not liable for
          indirect, incidental or consequential loss arising from your use of
          the Service, including a result in an exam or a course.
        </p>
      </LegalSection>

      <LegalSection title="Changes to these terms">
        <p>
          When we change these terms we change the date at the top. If you keep
          using the Service after a change takes effect, you accept the new
          terms.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>Questions about these terms? Write to {MAIL}.</p>
      </LegalSection>
    </LegalLayout>
  );
};

export default TermsPage;
