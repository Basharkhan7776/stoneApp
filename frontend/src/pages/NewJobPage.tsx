import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createJob } from '../api';

const MATERIALS = ['Granite', 'Quartz', 'Marble', 'Quartzite', 'Soapstone'];
const EDGE_PROFILES = ['Eased', 'Bevel', 'Bullnose', 'Half Bullnose', 'Ogee'];

export function NewJobPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [customerName, setCustomerName] = useState('');
  const [material, setMaterial] = useState(MATERIALS[0]);
  const [edgeProfile, setEdgeProfile] = useState(EDGE_PROFILES[0]);

  const save = useMutation({
    mutationFn: createJob,
    onSuccess: (job) => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      navigate(`/jobs/${job.id}`);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ customerName: customerName.trim(), material, edgeProfile });
  };

  return (
    <>
      <h1>New job</h1>
      {save.error && <p className="errors">{save.error.message}</p>}
      <form className="card form" onSubmit={handleSubmit}>
        <label>
          Customer
          <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
        </label>
        <label>
          Material
          <select value={material} onChange={(e) => setMaterial(e.target.value)}>
            {MATERIALS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Edge Profile
          <select value={edgeProfile} onChange={(e) => setEdgeProfile(e.target.value)}>
            {EDGE_PROFILES.map((edge) => (
              <option key={edge}>{edge}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="button" disabled={save.isPending}>
          {save.isPending ? 'Creating…' : 'Create & draw counter'}
        </button>
      </form>
    </>
  );
}
