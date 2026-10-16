const fs = require('fs');
const p = 'src/components/LockScreen.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  `                      value={password}
                      onChangeText={(t) => { setPassword(t); setError(''); }}
                      autoFocus
                      onSubmitEditing={submitPassword}`,
  `                      value={password}
                      onChangeText={(t) => { setPassword(t); setError(''); }}
                      onSubmitEditing={submitPassword}`
);

fs.writeFileSync(p, s);
console.log('lock autofocus removed');
