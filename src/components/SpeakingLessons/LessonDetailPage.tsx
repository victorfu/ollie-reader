import { Link } from "react-router-dom";
import { T } from "../common/T";

export default function LessonDetailPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <Link to="/speaking" className="text-sm text-accent"><T k="speaking.back" /></Link>
      <h1 className="text-3xl font-semibold tracking-tight"><T k="speaking.detail.title" /></h1>
    </div>
  );
}
