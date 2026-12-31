import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";

export function PasswordField({ id, value, onChange, placeholder, autoComplete, required = true, minLength, maxLength }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="login-password-wrap">
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        minLength={minLength}
        maxLength={maxLength}
        required={required}
      />
      <button
        type="button"
        className="login-reveal"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide password" : "Show password"}
      >
        {visible ? <EyeSlash size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
