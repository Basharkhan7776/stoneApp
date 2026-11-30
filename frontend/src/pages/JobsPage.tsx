import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { deleteJob, getJobs } from '../api';

export function JobsPage() {
  const queryClient = useQueryClient();
  const { data: jobs, error } = useQuery({ queryKey: ['jobs'], queryFn: getJobs });

  const remove = useMutation({
    mutationFn: deleteJob,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });

  if (error) return <p className="errors">{error.message}</p>;
  if (!jobs) return <p className="muted">Loading…</p>;

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="m-0">Jobs</h1>
      </div>
      {remove.error && <p className="errors mb-3">{remove.error.message}</p>}
      {jobs.length === 0 ? (
        <div className="card">
          <p className="muted m-0">
            No jobs yet. <Link to="/jobs/new">Create your first countertop quote</Link>.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Customer</th>
                <th>Material</th>
                <th>Edge</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td>{job.id}</td>
                  <td className="font-medium">
                    <Link to={`/jobs/${job.id}`}>{job.customerName}</Link>
                  </td>
                  <td>{job.material}</td>
                  <td className="muted">{job.edgeProfile || 'Eased'}</td>
                  <td className="text-right">
                    <button
                      type="button"
                      className="button-danger text-xs"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(job.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
